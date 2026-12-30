//! Pictures in the forms the Windows clipboard holds: a PNG file, and a bitmap
//! with a 124-byte header (`CF_DIBV5`).
//!
//! No app can use the clipboard while another has it open, so this slow work
//! happens before it is opened or after it is closed.

use std::io::Cursor;

use image::{
    DynamicImage, ExtendedColorType, ImageDecoder, ImageEncoder, RgbaImage,
    codecs::{
        bmp::BmpDecoder,
        png::{PngDecoder, PngEncoder},
    },
};

use crate::error::SnaphubError;

const HEADER_SIZE: usize = 124;
const BITS_PER_PIXEL: u16 = 32;
const BI_BITFIELDS: u32 = 3;
const RED: u32 = 0x00ff_0000;
const GREEN: u32 = 0x0000_ff00;
const BLUE: u32 = 0x0000_00ff;
const ALPHA: u32 = 0xff00_0000;
const SRGB: u32 = 0x7352_4742;
const INTENT_IMAGES: u32 = 4;

/// A picture as another app left it, not decoded yet.
pub(super) enum RawPicture {
    Png(Vec<u8>),
    Bitmap(Vec<u8>),
}

impl RawPicture {
    pub(super) fn decode(self) -> Result<RgbaImage, SnaphubError> {
        let image = match self {
            Self::Png(bytes) => decode(PngDecoder::new(Cursor::new(bytes))),
            Self::Bitmap(mut bytes) => {
                name_channels(&mut bytes);
                repeat_channels(&mut bytes);
                decode(BmpDecoder::new_without_file_header(Cursor::new(bytes)))
            }
        }
        .map_err(|error| {
            SnaphubError::Clipboard(format!("The copied image is damaged: {error}"))
        })?;
        if image.width() == 0 || image.height() == 0 {
            return Err(SnaphubError::Clipboard("The copied image is empty".into()));
        }
        Ok(image)
    }
}

fn decode(decoder: image::ImageResult<impl ImageDecoder>) -> image::ImageResult<RgbaImage> {
    Ok(DynamicImage::from_decoder(decoder?)?.into_rgba8())
}

/// Browsers leave see-through pixels in bitmaps whose header says there are none
/// (compression 0). Naming the colour channels makes the decoder keep them.
fn name_channels(bitmap: &mut [u8]) {
    if bitmap.len() < HEADER_SIZE
        || bitmap[14..16] != BITS_PER_PIXEL.to_le_bytes()
        || bitmap[16..20] != [0; 4]
        || bitmap[52..56] != ALPHA.to_le_bytes()
    {
        return;
    }
    bitmap[16..20].copy_from_slice(&BI_BITFIELDS.to_le_bytes());
    if bitmap[40..52] == [0; 12] {
        bitmap[40..44].copy_from_slice(&RED.to_le_bytes());
        bitmap[44..48].copy_from_slice(&GREEN.to_le_bytes());
        bitmap[48..52].copy_from_slice(&BLUE.to_le_bytes());
    }
}

/// The decoder expects the three colour channels a second time after the header.
/// Only some apps write them there, and without them it would skip three pixels.
fn repeat_channels(bitmap: &mut Vec<u8>) {
    if bitmap.len() < HEADER_SIZE || bitmap[16..20] != BI_BITFIELDS.to_le_bytes() {
        return;
    }
    let mut channels = [0; 12];
    channels.copy_from_slice(&bitmap[40..52]);
    if !bitmap[HEADER_SIZE..].starts_with(&channels) {
        bitmap.splice(HEADER_SIZE..HEADER_SIZE, channels);
    }
}

pub(super) fn png(image: &RgbaImage) -> Result<Vec<u8>, SnaphubError> {
    let mut bytes = Vec::new();
    PngEncoder::new(&mut bytes)
        .write_image(
            image.as_raw(),
            image.width(),
            image.height(),
            ExtendedColorType::Rgba8,
        )
        .map_err(SnaphubError::clipboard)?;
    Ok(bytes)
}

/// Rows run from the bottom up: Word can't paste a bitmap stored the other way.
pub(super) fn bitmap(image: &RgbaImage) -> Result<Vec<u8>, SnaphubError> {
    let width = i32::try_from(image.width()).map_err(SnaphubError::clipboard)?;
    let height = i32::try_from(image.height()).map_err(SnaphubError::clipboard)?;
    let size = u32::try_from(image.as_raw().len()).map_err(SnaphubError::clipboard)?;

    let mut bytes = Vec::with_capacity(HEADER_SIZE + image.as_raw().len());
    bytes.extend((HEADER_SIZE as u32).to_le_bytes());
    bytes.extend(width.to_le_bytes());
    bytes.extend(height.to_le_bytes());
    bytes.extend(1_u16.to_le_bytes());
    bytes.extend(BITS_PER_PIXEL.to_le_bytes());
    // Compression and size, then resolution and palette (unused), then the channels.
    for field in [
        BI_BITFIELDS,
        size,
        0,
        0,
        0,
        0,
        RED,
        GREEN,
        BLUE,
        ALPHA,
        SRGB,
    ] {
        bytes.extend(field.to_le_bytes());
    }
    // Colour endpoints and gamma, unused with sRGB.
    bytes.extend([0; 48]);
    bytes.extend(INTENT_IMAGES.to_le_bytes());
    bytes.resize(HEADER_SIZE, 0);

    let row = image.width() as usize * 4;
    if row > 0 {
        for pixels in image.as_raw().chunks_exact(row).rev() {
            let start = bytes.len();
            bytes.extend_from_slice(pixels);
            for pixel in bytes[start..].chunks_exact_mut(4) {
                pixel.swap(0, 2);
            }
        }
    }
    Ok(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> RgbaImage {
        RgbaImage::from_fn(3, 2, |x, y| {
            image::Rgba([
                10 + x as u8,
                100 + y as u8,
                200,
                if x == 0 { 128 } else { 255 },
            ])
        })
    }

    #[test]
    fn both_forms_give_the_same_picture_back() {
        let image = sample();
        let png = RawPicture::Png(png(&image).expect("png"));
        let bitmap = RawPicture::Bitmap(bitmap(&image).expect("bitmap"));
        assert_eq!(png.decode().expect("png decodes"), image);
        assert_eq!(bitmap.decode().expect("bitmap decodes"), image);
    }

    #[test]
    fn the_bitmap_is_a_header_and_rows_from_the_bottom_up() {
        let bytes = bitmap(&sample()).expect("bitmap");
        assert_eq!(bytes.len(), HEADER_SIZE + 3 * 2 * 4);
        assert_eq!(bytes[56..60], SRGB.to_le_bytes());
        assert_eq!(bytes[108..112], INTENT_IMAGES.to_le_bytes());
        // Blue, green, red, alpha of the bottom-left pixel.
        assert_eq!(bytes[HEADER_SIZE..HEADER_SIZE + 4], [200, 101, 10, 128]);
    }

    #[test]
    fn a_browser_bitmap_keeps_its_see_through_pixels() {
        let image = sample();
        let mut bytes = bitmap(&image).expect("bitmap");
        bytes[16..20].fill(0);
        bytes[40..52].fill(0);
        assert_eq!(RawPicture::Bitmap(bytes).decode().expect("decodes"), image);
    }

    #[test]
    fn channels_repeated_after_the_header_are_not_pixels() {
        let image = sample();
        let mut bytes = bitmap(&image).expect("bitmap");
        repeat_channels(&mut bytes);
        assert_eq!(bytes.len(), HEADER_SIZE + 12 + 3 * 2 * 4);
        assert_eq!(RawPicture::Bitmap(bytes).decode().expect("decodes"), image);
    }

    #[test]
    fn damaged_pictures_are_errors() {
        for picture in [
            RawPicture::Png(vec![1, 2, 3]),
            RawPicture::Bitmap(Vec::new()),
            RawPicture::Bitmap(vec![0; HEADER_SIZE]),
        ] {
            assert!(picture.decode().is_err());
        }
    }
}
