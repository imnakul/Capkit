use std::{
    collections::VecDeque,
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
};

use serde::Deserialize;
use windows::{
    Win32::{
        Media::MediaFoundation::{
            IMFMediaType, IMFSample, IMFSourceReader, MF_MT_AUDIO_BITS_PER_SAMPLE,
            MF_MT_AUDIO_NUM_CHANNELS, MF_MT_AUDIO_SAMPLES_PER_SECOND, MF_MT_FRAME_RATE,
            MF_MT_FRAME_SIZE, MF_MT_MAJOR_TYPE, MF_MT_SUBTYPE, MF_PD_DURATION,
            MF_SOURCE_READER_ALL_STREAMS, MF_SOURCE_READER_FIRST_AUDIO_STREAM,
            MF_SOURCE_READER_FIRST_VIDEO_STREAM, MF_SOURCE_READER_MEDIASOURCE,
            MF_SOURCE_READERF_ENDOFSTREAM, MFAudioFormat_AAC, MFAudioFormat_PCM, MFCreateMediaType,
            MFCreateSinkWriterFromURL, MFCreateSourceReaderFromURL, MFMediaType_Audio,
            MFVideoFormat_H264,
        },
        System::Com::{
            COINIT_MULTITHREADED, CoInitializeEx, CoUninitialize,
            StructuredStorage::PropVariantToUInt64,
        },
    },
    core::HSTRING,
};

use crate::error::SnaphubError;

use super::{audio::AudioEncoder, encoder};

const VIDEO: u32 = MF_SOURCE_READER_FIRST_VIDEO_STREAM.0 as u32;
const AUDIO: u32 = MF_SOURCE_READER_FIRST_AUDIO_STREAM.0 as u32;
const ALL: u32 = MF_SOURCE_READER_ALL_STREAMS.0 as u32;
const END: u32 = MF_SOURCE_READERF_ENDOFSTREAM.0 as u32;
const HNS: i64 = 10_000_000;
const OUTPUT_RATE: u64 = 48_000;
const BLOCK: usize = 1024;

struct Com;
impl Com {
    fn enter() -> Result<Self, SnaphubError> {
        // SAFETY: COM is balanced on the same worker thread by Drop.
        unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) }
            .ok()
            .map_err(SnaphubError::encode)?;
        let context = Self;
        encoder::startup()?;
        Ok(context)
    }
}
impl Drop for Com {
    fn drop(&mut self) {
        // SAFETY: this thread entered COM successfully in enter().
        unsafe { CoUninitialize() };
    }
}

fn reader(path: &Path) -> Result<IMFSourceReader, SnaphubError> {
    // SAFETY: the URL stays live for the call and there is no async callback.
    unsafe { MFCreateSourceReaderFromURL(&HSTRING::from(path.as_os_str()), None) }
        .map_err(SnaphubError::encode)
}

fn read_sample(
    reader: &IMFSourceReader,
    stream: u32,
) -> Result<Option<(IMFSample, i64)>, SnaphubError> {
    loop {
        let mut flags = 0;
        let mut time = 0;
        let mut sample = None;
        // SAFETY: all out parameters are initialized local storage.
        unsafe {
            reader.ReadSample(
                stream,
                0,
                None,
                Some(&mut flags),
                Some(&mut time),
                Some(&mut sample),
            )
        }
        .map_err(SnaphubError::encode)?;
        if let Some(sample) = sample {
            return Ok(Some((sample, time)));
        }
        if flags & END != 0 {
            return Ok(None);
        }
    }
}

fn video_type(reader: &IMFSourceReader) -> Result<IMFMediaType, SnaphubError> {
    // SAFETY: the source reader is live and its native stream is inspected before use.
    unsafe {
        let media_type = reader
            .GetNativeMediaType(VIDEO, 0)
            .map_err(SnaphubError::encode)?;
        if media_type
            .GetGUID(&MF_MT_SUBTYPE)
            .map_err(SnaphubError::encode)?
            != MFVideoFormat_H264
        {
            return Err(SnaphubError::Encode("Choose an H.264 MP4 video".into()));
        }
        Ok(media_type)
    }
}

pub(crate) fn inspect_import(path: &Path) -> Result<(u32, u32, u32, f64, bool), SnaphubError> {
    let _com = Com::enter()?;
    let reader = reader(path)?;
    let video = video_type(&reader)?;
    // SAFETY: all attributes are read from live Media Foundation objects.
    unsafe {
        let dimensions = video
            .GetUINT64(&MF_MT_FRAME_SIZE)
            .map_err(SnaphubError::encode)?;
        let rate = video
            .GetUINT64(&MF_MT_FRAME_RATE)
            .map_err(SnaphubError::encode)?;
        let duration = reader
            .GetPresentationAttribute(MF_SOURCE_READER_MEDIASOURCE.0 as u32, &MF_PD_DURATION)
            .map_err(SnaphubError::encode)?;
        let seconds =
            PropVariantToUInt64(&duration).map_err(SnaphubError::encode)? as f64 / HNS as f64;
        let has_audio = if let Ok(audio) = reader.GetNativeMediaType(AUDIO, 0) {
            if audio
                .GetGUID(&MF_MT_SUBTYPE)
                .map_err(SnaphubError::encode)?
                != MFAudioFormat_AAC
            {
                return Err(SnaphubError::Encode("Choose an MP4 with AAC audio".into()));
            }
            true
        } else {
            false
        };
        let fps = ((rate >> 32) as f64 / f64::from((rate as u32).max(1)))
            .round()
            .clamp(1.0, 240.0);
        let (width, height) = ((dimensions >> 32) as u32, dimensions as u32);
        if seconds <= 0.0 || width < 2 || height < 2 {
            return Err(SnaphubError::Encode(
                "The video has no playable frames".into(),
            ));
        }
        Ok((width, height, fps as u32, seconds, has_audio))
    }
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AudioInput {
    pub path: PathBuf,
    pub gain: f64,
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AudioClip {
    pub at: f64,
    pub start: f64,
    pub length: f64,
    pub fade_in: f64,
    pub fade_out: f64,
    pub tracks: Vec<AudioInput>,
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AudioPlan {
    pub duration: f64,
    pub fade_in: f64,
    pub fade_out: f64,
    pub clips: Vec<AudioClip>,
}

struct PcmReader {
    reader: IMFSourceReader,
    pcm: Vec<i16>,
    from: u64,
    rate: u32,
    channels: u32,
    ended: bool,
}

impl PcmReader {
    fn new(path: &Path) -> Result<Self, SnaphubError> {
        let reader = reader(path)?;
        // SAFETY: all media objects remain live for the calls, and the input
        // selects one stream so video packets are never decoded here.
        let (rate, channels) = unsafe {
            reader
                .SetStreamSelection(ALL, false)
                .map_err(SnaphubError::audio)?;
            reader
                .SetStreamSelection(AUDIO, true)
                .map_err(SnaphubError::audio)?;
            let media = MFCreateMediaType().map_err(SnaphubError::audio)?;
            media
                .SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Audio)
                .map_err(SnaphubError::audio)?;
            media
                .SetGUID(&MF_MT_SUBTYPE, &MFAudioFormat_PCM)
                .map_err(SnaphubError::audio)?;
            media
                .SetUINT32(&MF_MT_AUDIO_BITS_PER_SAMPLE, 16)
                .map_err(SnaphubError::audio)?;
            reader
                .SetCurrentMediaType(AUDIO, None, &media)
                .map_err(SnaphubError::audio)?;
            let actual = reader
                .GetCurrentMediaType(AUDIO)
                .map_err(SnaphubError::audio)?;
            if actual
                .GetUINT32(&MF_MT_AUDIO_BITS_PER_SAMPLE)
                .map_err(SnaphubError::audio)?
                != 16
            {
                return Err(SnaphubError::Audio(
                    "The audio decoder did not produce 16-bit samples".into(),
                ));
            }
            (
                actual
                    .GetUINT32(&MF_MT_AUDIO_SAMPLES_PER_SECOND)
                    .map_err(SnaphubError::audio)?,
                actual
                    .GetUINT32(&MF_MT_AUDIO_NUM_CHANNELS)
                    .map_err(SnaphubError::audio)?,
            )
        };
        if rate == 0 || channels == 0 {
            return Err(SnaphubError::Audio("The audio format is incomplete".into()));
        }
        Ok(Self {
            reader,
            pcm: Vec::new(),
            from: 0,
            rate,
            channels,
            ended: false,
        })
    }

    fn stereo_at(&mut self, seconds: f64) -> Result<[f64; 2], SnaphubError> {
        let frame = (seconds * f64::from(self.rate)).round() as u64;
        let channels = self.channels as usize;
        while !self.ended
            && (self.pcm.is_empty() || frame >= self.from + (self.pcm.len() / channels) as u64)
        {
            let Some((sample, time)) = read_sample(&self.reader, AUDIO)? else {
                self.ended = true;
                break;
            };
            self.from = (time.max(0) as u64 * u64::from(self.rate) + HNS as u64 / 2) / HNS as u64;
            // SAFETY: Media Foundation reports the initialized byte count.
            // We copy samples before unlocking the buffer and keep one packet.
            unsafe {
                let buffer = sample
                    .ConvertToContiguousBuffer()
                    .map_err(SnaphubError::audio)?;
                let mut data = std::ptr::null_mut();
                let mut length = 0;
                buffer
                    .Lock(&mut data, None, Some(&mut length))
                    .map_err(SnaphubError::audio)?;
                self.pcm.clear();
                if length > 0 && !data.is_null() {
                    let bytes = std::slice::from_raw_parts(data, length as usize);
                    self.pcm.extend(
                        bytes
                            .as_chunks::<2>()
                            .0
                            .iter()
                            .copied()
                            .map(i16::from_le_bytes),
                    );
                }
                buffer.Unlock().map_err(SnaphubError::audio)?;
            }
        }
        let Some(offset) = frame.checked_sub(self.from) else {
            return Ok([0.0; 2]);
        };
        let sample = offset as usize * channels;
        Ok([
            f64::from(*self.pcm.get(sample).unwrap_or(&0)),
            f64::from(
                *self
                    .pcm
                    .get(sample + usize::from(channels > 1))
                    .unwrap_or(&0),
            ),
        ])
    }
}

fn envelope(time: f64, duration: f64, fade_in: f64, fade_out: f64) -> f64 {
    let entrance = if fade_in > 0.0 { time / fade_in } else { 1.0 };
    let exit = if fade_out > 0.0 {
        (duration - time) / fade_out
    } else {
        1.0
    };
    entrance.min(exit).clamp(0.0, 1.0)
}

struct ActiveAudio {
    clip: AudioClip,
    tracks: Vec<(PcmReader, f64)>,
}

struct AudioMixer {
    clips: VecDeque<AudioClip>,
    active: Vec<ActiveAudio>,
    plan: AudioPlan,
    frame: u64,
}

impl AudioMixer {
    fn write_to(&mut self, encoder: &mut AudioEncoder, end: f64) -> Result<(), SnaphubError> {
        let until = (end.min(self.plan.duration) * OUTPUT_RATE as f64).round() as u64;
        let mut pcm = Vec::with_capacity(BLOCK * 2);
        while self.frame < until {
            pcm.clear();
            for _ in 0..BLOCK.min((until - self.frame) as usize) {
                let time = self.frame as f64 / OUTPUT_RATE as f64;
                self.active
                    .retain(|entry| time < entry.clip.at + entry.clip.length);
                while self.clips.front().is_some_and(|clip| clip.at <= time) {
                    let clip = self.clips.pop_front().expect("front was checked");
                    let tracks = clip
                        .tracks
                        .iter()
                        .filter(|track| track.gain > 0.0)
                        .map(|track| Ok((PcmReader::new(&track.path)?, track.gain)))
                        .collect::<Result<Vec<_>, SnaphubError>>()?;
                    self.active.push(ActiveAudio { clip, tracks });
                }
                let mut mixed = [0.0; 2];
                for entry in &mut self.active {
                    let local = time - entry.clip.at;
                    let gain = envelope(
                        local,
                        entry.clip.length,
                        entry.clip.fade_in,
                        entry.clip.fade_out,
                    );
                    for (reader, level) in &mut entry.tracks {
                        let stereo = reader.stereo_at(entry.clip.start + local)?;
                        for channel in 0..2 {
                            mixed[channel] += stereo[channel] * gain * *level;
                        }
                    }
                }
                let fade = envelope(
                    time,
                    self.plan.duration,
                    self.plan.fade_in,
                    self.plan.fade_out,
                );
                pcm.extend(
                    mixed.map(|value| (value * fade).round().clamp(-32768.0, 32767.0) as i16),
                );
                self.frame += 1;
            }
            encoder.write(&pcm)?;
        }
        Ok(())
    }
}

pub(crate) fn mux_audio_in_place(
    video: &Path,
    mut plan: AudioPlan,
    cancelled: Option<&AtomicBool>,
) -> Result<(), SnaphubError> {
    if !plan
        .clips
        .iter()
        .any(|clip| clip.tracks.iter().any(|track| track.gain > 0.0))
    {
        return Ok(());
    }
    let destination = video.with_file_name(format!(".capkit-mixed-{}.mp4", uuid::Uuid::new_v4()));
    plan.clips
        .sort_by(|left, right| left.at.total_cmp(&right.at));
    let result = mux_audio(video, &destination, plan, cancelled)
        .and_then(|()| std::fs::rename(&destination, video).map_err(SnaphubError::encode));
    if result.is_err() {
        let _ = std::fs::remove_file(&destination);
    }
    result
}

fn mux_audio(
    video: &Path,
    destination: &Path,
    mut plan: AudioPlan,
    cancelled: Option<&AtomicBool>,
) -> Result<(), SnaphubError> {
    let _com = Com::enter()?;
    let input = reader(video)?;
    let kind = video_type(&input)?;
    // SAFETY: the reader selects the compressed video stream and the sink
    // receives the identical input/output media type for H.264 passthrough.
    let (writer, stream) = unsafe {
        input
            .SetStreamSelection(ALL, false)
            .map_err(SnaphubError::encode)?;
        input
            .SetStreamSelection(VIDEO, true)
            .map_err(SnaphubError::encode)?;
        input
            .SetCurrentMediaType(VIDEO, None, &kind)
            .map_err(SnaphubError::encode)?;
        let writer = MFCreateSinkWriterFromURL(&HSTRING::from(destination.as_os_str()), None, None)
            .map_err(SnaphubError::encode)?;
        let stream = writer.AddStream(&kind).map_err(SnaphubError::encode)?;
        writer
            .SetInputMediaType(stream, &kind, None)
            .map_err(SnaphubError::encode)?;
        (writer, stream)
    };
    let mut encoder = AudioEncoder::attach(writer.clone())?;
    let mut mixer = AudioMixer {
        clips: std::mem::take(&mut plan.clips).into(),
        active: Vec::new(),
        frame: 0,
        plan,
    };
    // SAFETY: both streams are configured and no samples have been written.
    unsafe { writer.BeginWriting() }.map_err(SnaphubError::encode)?;
    while let Some((sample, time)) = read_sample(&input, VIDEO)? {
        if cancelled.is_some_and(|flag| flag.load(Ordering::Acquire)) {
            return Err(SnaphubError::Export("Studio export was cancelled".into()));
        }
        mixer.write_to(&mut encoder, time.max(0) as f64 / HNS as f64)?;
        // SAFETY: the sample uses the configured compressed video type.
        unsafe { writer.WriteSample(stream, &sample) }.map_err(SnaphubError::encode)?;
    }
    mixer.write_to(&mut encoder, mixer.plan.duration)?;
    // SAFETY: all writes have completed before finalization.
    unsafe { writer.Finalize() }.map_err(SnaphubError::encode)
}
