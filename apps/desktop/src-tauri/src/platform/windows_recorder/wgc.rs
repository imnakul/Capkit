use std::{
    mem::ManuallyDrop,
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
    },
};

use windows::Foundation::TypedEventHandler;
use windows::Graphics::Capture::{
    Direct3D11CaptureFrame, Direct3D11CaptureFramePool, GraphicsCaptureItem, GraphicsCaptureSession,
};
use windows::Graphics::DirectX::Direct3D11::IDirect3DDevice;
use windows::Graphics::DirectX::DirectXPixelFormat;
use windows::Graphics::SizeInt32;
use windows::Win32::Foundation::{HMODULE, HWND, RECT};
use windows::Win32::Graphics::Direct3D::D3D_DRIVER_TYPE_HARDWARE;
use windows::Win32::Graphics::Direct3D11::{
    D3D11_BIND_RENDER_TARGET, D3D11_BOX, D3D11_CREATE_DEVICE_BGRA_SUPPORT,
    D3D11_CREATE_DEVICE_VIDEO_SUPPORT, D3D11_SDK_VERSION, D3D11_TEXTURE2D_DESC,
    D3D11_USAGE_DEFAULT, D3D11_VIDEO_COLOR, D3D11_VIDEO_COLOR_0, D3D11_VIDEO_COLOR_RGBA,
    D3D11_VIDEO_FRAME_FORMAT_PROGRESSIVE, D3D11_VIDEO_PROCESSOR_CONTENT_DESC,
    D3D11_VIDEO_PROCESSOR_INPUT_VIEW_DESC, D3D11_VIDEO_PROCESSOR_OUTPUT_VIEW_DESC,
    D3D11_VIDEO_PROCESSOR_STREAM, D3D11_VIDEO_USAGE_PLAYBACK_NORMAL,
    D3D11_VPIV_DIMENSION_TEXTURE2D, D3D11_VPOV_DIMENSION_TEXTURE2D, D3D11CreateDevice,
    ID3D11Device, ID3D11DeviceContext, ID3D11Texture2D, ID3D11VideoContext, ID3D11VideoDevice,
    ID3D11VideoProcessor, ID3D11VideoProcessorInputView, ID3D11VideoProcessorOutputView,
};
use windows::Win32::Graphics::Dxgi::Common::{
    DXGI_FORMAT_B8G8R8A8_UNORM, DXGI_RATIONAL, DXGI_SAMPLE_DESC,
};
use windows::Win32::Graphics::Dxgi::IDXGIDevice;
use windows::Win32::Graphics::Gdi::HMONITOR;
use windows::Win32::System::WinRT::Direct3D11::{
    CreateDirect3D11DeviceFromDXGIDevice, IDirect3DDxgiInterfaceAccess,
};
use windows::Win32::System::WinRT::Graphics::Capture::IGraphicsCaptureItemInterop;
use windows::Win32::UI::WindowsAndMessaging::IsIconic;
use windows::core::{Interface, Result as WindowsResult};

use crate::error::SnaphubError;

#[derive(Clone, Copy)]
pub enum CaptureTarget {
    Monitor(HMONITOR),
    Window(HWND),
}

#[derive(Default)]
struct LatestFrame {
    frame: Option<Direct3D11CaptureFrame>,
    stopped: bool,
}

struct VideoFit {
    size: SizeInt32,
    input_texture: ID3D11Texture2D,
    input: ID3D11VideoProcessorInputView,
    processor: ID3D11VideoProcessor,
    output: ID3D11VideoProcessorOutputView,
}

pub struct CaptureStream {
    device: ID3D11Device,
    context: ID3D11DeviceContext,
    winrt_device: IDirect3DDevice,
    item: GraphicsCaptureItem,
    session: GraphicsCaptureSession,
    frame_pool: Direct3D11CaptureFramePool,
    frame_token: i64,
    closed_token: i64,
    closed: Arc<AtomicBool>,
    latest: Arc<Mutex<LatestFrame>>,
    staging: ID3D11Texture2D,
    pool_size: SizeInt32,
    target: CaptureTarget,
    crop: D3D11_BOX,
    video_fit: Option<VideoFit>,
    pub width: u32,
    pub height: u32,
}

// SAFETY: every COM interface held here is free-threaded (the frame pool is
// created with `CreateFreeThreaded`, and the D3D11 device is created without
// `SINGLETHREADED`), and all mutable state is behind a mutex.
unsafe impl Send for CaptureStream {}

/// True when this Windows build exposes Windows Graphics Capture at all.
pub fn is_supported() -> bool {
    GraphicsCaptureSession::IsSupported().unwrap_or(false)
}

fn create_device() -> WindowsResult<(ID3D11Device, ID3D11DeviceContext)> {
    let mut device = None;
    let mut context = None;
    // SAFETY: out-parameters are owned locals and checked immediately after.
    unsafe {
        D3D11CreateDevice(
            None,
            D3D_DRIVER_TYPE_HARDWARE,
            HMODULE::default(),
            // BGRA for the capture format, VIDEO for the encoder's transform.
            D3D11_CREATE_DEVICE_BGRA_SUPPORT | D3D11_CREATE_DEVICE_VIDEO_SUPPORT,
            None,
            D3D11_SDK_VERSION,
            Some(&mut device),
            None,
            Some(&mut context),
        )?;
    }
    Ok((
        device.expect("D3D11CreateDevice returned success without a device"),
        context.expect("D3D11CreateDevice returned success without a context"),
    ))
}

impl CaptureStream {
    /// Begins capturing a window or a display with an optional display-local crop.
    pub fn start(
        target: CaptureTarget,
        region: Option<(u32, u32, u32, u32)>,
        capture_cursor: bool,
    ) -> Result<Self, SnaphubError> {
        if !is_supported() {
            return Err(SnaphubError::Record(
                "Screen recording needs Windows 10 version 2004 or newer".into(),
            ));
        }

        let (device, context) = create_device().map_err(SnaphubError::record)?;
        let dxgi: IDXGIDevice = device.cast().map_err(SnaphubError::record)?;
        // SAFETY: `dxgi` is a live interface obtained from our own device.
        let winrt_device: IDirect3DDevice = unsafe { CreateDirect3D11DeviceFromDXGIDevice(&dxgi) }
            .map_err(SnaphubError::record)?
            .cast()
            .map_err(SnaphubError::record)?;

        let interop = windows::core::factory::<GraphicsCaptureItem, IGraphicsCaptureItemInterop>()
            .map_err(SnaphubError::record)?;
        // SAFETY: the handle was validated against the selected capture source.
        let item: GraphicsCaptureItem = unsafe {
            match target {
                CaptureTarget::Monitor(monitor) => interop.CreateForMonitor(monitor),
                CaptureTarget::Window(window) => interop.CreateForWindow(window),
            }
        }
        .map_err(SnaphubError::record)?;

        let item_size: SizeInt32 = item.Size().map_err(SnaphubError::record)?;
        if item_size.Width < 2 || item_size.Height < 2 {
            return Err(SnaphubError::Record(
                "The capture target is too small".into(),
            ));
        }
        let source_width = item_size.Width as u32;
        let source_height = item_size.Height as u32;

        // Encoders reject odd dimensions, so every crop is rounded down to even.
        let (left, top, width, height) = match region {
            Some((x, y, w, h)) => {
                let left = x.min(source_width.saturating_sub(2));
                let top = y.min(source_height.saturating_sub(2));
                let width = w.min(source_width - left).max(2) & !1;
                let height = h.min(source_height - top).max(2) & !1;
                (left, top, width, height)
            }
            None => (0, 0, source_width & !1, source_height & !1),
        };

        // `CreateFreeThreaded` rather than `Create`: the plain constructor needs a
        // DispatcherQueue on the calling thread, which a worker thread lacks.
        let frame_pool = Direct3D11CaptureFramePool::CreateFreeThreaded(
            &winrt_device,
            DirectXPixelFormat::B8G8R8A8UIntNormalized,
            2,
            item_size,
        )
        .map_err(SnaphubError::record)?;

        let session = frame_pool
            .CreateCaptureSession(&item)
            .map_err(SnaphubError::record)?;
        // The hardware cursor is deliberately excluded by default: burning it in
        // makes the smooth-cursor track impossible to render later.
        let _ = session.SetIsCursorCaptureEnabled(capture_cursor);
        // Only Windows 11 permits suppressing the capture border, so this is
        // best-effort and its failure is not worth surfacing.
        let _ = session.SetIsBorderRequired(false);

        let latest = Arc::new(Mutex::new(LatestFrame::default()));
        let sink = Arc::clone(&latest);
        let frame_token = frame_pool
            .FrameArrived(&TypedEventHandler::new(
                move |pool: windows::core::Ref<'_, Direct3D11CaptureFramePool>, _| {
                    let Some(pool) = pool.as_ref() else {
                        return Ok(());
                    };
                    let frame = pool.TryGetNextFrame()?;
                    if let Ok(mut slot) = sink.lock()
                        && !slot.stopped
                    {
                        slot.frame = Some(frame);
                    }
                    Ok(())
                },
            ))
            .map_err(SnaphubError::record)?;
        let closed = Arc::new(AtomicBool::new(false));
        let signal = Arc::clone(&closed);
        let closed_token = item
            .Closed(&TypedEventHandler::new(move |_, _| {
                signal.store(true, Ordering::Release);
                Ok(())
            }))
            .map_err(SnaphubError::record)?;

        let staging = Self::create_staging(
            &device,
            width,
            height,
            matches!(target, CaptureTarget::Window(_)),
        )?;

        let stream = Self {
            device,
            context,
            winrt_device,
            item,
            session,
            frame_pool,
            frame_token,
            closed_token,
            closed,
            latest,
            staging,
            pool_size: item_size,
            target,
            video_fit: None,
            crop: D3D11_BOX {
                left,
                top,
                front: 0,
                right: left + width,
                bottom: top + height,
                back: 1,
            },
            width,
            height,
        };
        stream
            .session
            .StartCapture()
            .map_err(SnaphubError::record)?;
        Ok(stream)
    }

    fn create_staging(
        device: &ID3D11Device,
        width: u32,
        height: u32,
        render_target: bool,
    ) -> Result<ID3D11Texture2D, SnaphubError> {
        let desc = D3D11_TEXTURE2D_DESC {
            Width: width,
            Height: height,
            MipLevels: 1,
            ArraySize: 1,
            Format: DXGI_FORMAT_B8G8R8A8_UNORM,
            SampleDesc: DXGI_SAMPLE_DESC {
                Count: 1,
                Quality: 0,
            },
            Usage: D3D11_USAGE_DEFAULT,
            BindFlags: if render_target {
                D3D11_BIND_RENDER_TARGET.0 as u32
            } else {
                0
            },
            CPUAccessFlags: 0,
            MiscFlags: 0,
        };
        let mut texture = None;
        // SAFETY: `desc` is fully initialised and the out-parameter is a local.
        unsafe { device.CreateTexture2D(&desc, None, Some(&mut texture)) }
            .map_err(SnaphubError::record)?;
        texture.ok_or_else(|| SnaphubError::Record("Could not allocate a capture texture".into()))
    }

    pub fn device(&self) -> &ID3D11Device {
        &self.device
    }

    pub fn target_closed(&self) -> bool {
        self.closed.load(Ordering::Acquire)
    }

    pub fn minimized(&self) -> bool {
        match self.target {
            // SAFETY: IsIconic queries window state without dereferencing the handle.
            CaptureTarget::Window(window) => unsafe { IsIconic(window) }.as_bool(),
            CaptureTarget::Monitor(_) => false,
        }
    }

    pub fn content_size(&self) -> (u32, u32) {
        (self.pool_size.Width as u32, self.pool_size.Height as u32)
    }

    /// Copies new content onto the GPU encoder surface. The previous image
    /// remains available when WGC delivers no frame for a static source.
    pub fn take_frame(&mut self) -> Result<bool, SnaphubError> {
        let frame = self
            .latest
            .lock()
            .map_err(SnaphubError::record)?
            .frame
            .take();
        let Some(frame) = frame else {
            return Ok(false);
        };
        let size = frame.ContentSize().map_err(SnaphubError::record)?;
        if size.Width < 2 || size.Height < 2 {
            return Ok(false);
        }
        let surface = frame.Surface().map_err(SnaphubError::record)?;
        let access: IDirect3DDxgiInterfaceAccess = surface.cast().map_err(SnaphubError::record)?;
        // SAFETY: the frame owns its surface until copying is queued below.
        let texture: ID3D11Texture2D =
            unsafe { access.GetInterface() }.map_err(SnaphubError::record)?;
        let can_copy =
            size.Width >= self.crop.right as i32 && size.Height >= self.crop.bottom as i32;
        let bigger_than_pool =
            size.Width > self.pool_size.Width || size.Height > self.pool_size.Height;
        let window = matches!(self.target, CaptureTarget::Window(_));
        if window
            && !bigger_than_pool
            && (size.Width as u32 != self.width || size.Height as u32 != self.height)
        {
            self.fit_window(&texture, size)
                .map_err(SnaphubError::record)?;
        } else if can_copy && !bigger_than_pool {
            // SAFETY: the region is within the frame and destination sizes.
            unsafe {
                self.context.CopySubresourceRegion(
                    &self.staging,
                    0,
                    0,
                    0,
                    0,
                    &texture,
                    0,
                    Some(&self.crop),
                );
            }
        }
        drop((texture, access, surface, frame));
        if size != self.pool_size {
            self.latest
                .lock()
                .map_err(SnaphubError::record)?
                .frame
                .take();
            self.frame_pool
                .Recreate(
                    &self.winrt_device,
                    DirectXPixelFormat::B8G8R8A8UIntNormalized,
                    2,
                    size,
                )
                .map_err(SnaphubError::record)?;
            self.pool_size = size;
        }
        Ok(!bigger_than_pool && (window || can_copy))
    }

    fn fit_window(&mut self, texture: &ID3D11Texture2D, size: SizeInt32) -> WindowsResult<()> {
        let device: ID3D11VideoDevice = self.device.cast()?;
        let context: ID3D11VideoContext = self.context.cast()?;
        if self.video_fit.as_ref().is_none_or(|fit| fit.size != size) {
            let rate = DXGI_RATIONAL {
                Numerator: 60,
                Denominator: 1,
            };
            let description = D3D11_VIDEO_PROCESSOR_CONTENT_DESC {
                InputFrameFormat: D3D11_VIDEO_FRAME_FORMAT_PROGRESSIVE,
                InputFrameRate: rate,
                OutputFrameRate: rate,
                InputWidth: size.Width as u32,
                InputHeight: size.Height as u32,
                OutputWidth: self.width,
                OutputHeight: self.height,
                Usage: D3D11_VIDEO_USAGE_PLAYBACK_NORMAL,
            };
            let mut output = None;
            let mut input = None;
            let input_texture =
                Self::create_staging(&self.device, size.Width as u32, size.Height as u32, true)
                    .map_err(|error| {
                        windows::core::Error::new(
                            windows::Win32::Foundation::E_FAIL,
                            error.to_string(),
                        )
                    })?;
            // SAFETY: the descriptors and resources are live for these calls.
            let processor = unsafe {
                let enumerator = device.CreateVideoProcessorEnumerator(&description)?;
                let processor = device.CreateVideoProcessor(&enumerator, 0)?;
                device.CreateVideoProcessorOutputView(
                    &self.staging,
                    &enumerator,
                    &D3D11_VIDEO_PROCESSOR_OUTPUT_VIEW_DESC {
                        ViewDimension: D3D11_VPOV_DIMENSION_TEXTURE2D,
                        ..Default::default()
                    },
                    Some(&mut output),
                )?;
                device.CreateVideoProcessorInputView(
                    &input_texture,
                    &enumerator,
                    &D3D11_VIDEO_PROCESSOR_INPUT_VIEW_DESC {
                        ViewDimension: D3D11_VPIV_DIMENSION_TEXTURE2D,
                        ..Default::default()
                    },
                    Some(&mut input),
                )?;
                let black = D3D11_VIDEO_COLOR {
                    Anonymous: D3D11_VIDEO_COLOR_0 {
                        RGBA: D3D11_VIDEO_COLOR_RGBA {
                            R: 0.0,
                            G: 0.0,
                            B: 0.0,
                            A: 1.0,
                        },
                    },
                };
                context.VideoProcessorSetOutputBackgroundColor(&processor, false, &black);
                processor
            };
            self.video_fit = Some(VideoFit {
                size,
                input_texture,
                input: input.ok_or_else(windows::core::Error::empty)?,
                processor,
                output: output.ok_or_else(windows::core::Error::empty)?,
            });
        }
        let fit = self.video_fit.as_ref().expect("video processor configured");
        let source = RECT {
            left: 0,
            top: 0,
            right: size.Width,
            bottom: size.Height,
        };
        let target = fit_rect(
            (size.Width as u32, size.Height as u32),
            (self.width, self.height),
        );
        let dest = RECT {
            left: target.0 as i32,
            top: target.1 as i32,
            right: (target.0 + target.2) as i32,
            bottom: (target.1 + target.3) as i32,
        };
        let source_box = D3D11_BOX {
            left: 0,
            top: 0,
            front: 0,
            right: size.Width as u32,
            bottom: size.Height as u32,
            back: 1,
        };
        // SAFETY: both textures and view descriptors are live and the source
        // box covers only the reported pixels in the frame pool texture.
        unsafe {
            self.context.CopySubresourceRegion(
                &fit.input_texture,
                0,
                0,
                0,
                0,
                texture,
                0,
                Some(&source_box),
            );
            context.VideoProcessorSetStreamSourceRect(&fit.processor, 0, true, Some(&source));
            context.VideoProcessorSetStreamDestRect(&fit.processor, 0, true, Some(&dest));
            let mut stream = D3D11_VIDEO_PROCESSOR_STREAM {
                Enable: true.into(),
                pInputSurface: ManuallyDrop::new(Some(fit.input.clone())),
                ..Default::default()
            };
            let result = context.VideoProcessorBlt(
                &fit.processor,
                &fit.output,
                0,
                std::slice::from_ref(&stream),
            );
            ManuallyDrop::drop(&mut stream.pInputSurface);
            result
        }
    }

    /// The texture the encoder reads. Always the cropped output size.
    pub fn staging(&self) -> &ID3D11Texture2D {
        &self.staging
    }

    pub fn stop(&self) {
        if let Ok(mut slot) = self.latest.lock() {
            if slot.stopped {
                return;
            }
            slot.stopped = true;
            slot.frame.take();
        }
        let _ = self.frame_pool.RemoveFrameArrived(self.frame_token);
        let _ = self.item.RemoveClosed(self.closed_token);
        let _ = self.session.Close();
        let _ = self.frame_pool.Close();
    }
}

pub(super) fn fit_rect(input: (u32, u32), output: (u32, u32)) -> (u32, u32, u32, u32) {
    let scale =
        (f64::from(output.0) / f64::from(input.0)).min(f64::from(output.1) / f64::from(input.1));
    let width = (f64::from(input.0) * scale).round() as u32;
    let height = (f64::from(input.1) * scale).round() as u32;
    (
        (output.0 - width) / 2,
        (output.1 - height) / 2,
        width,
        height,
    )
}

impl Drop for CaptureStream {
    fn drop(&mut self) {
        self.stop();
    }
}
