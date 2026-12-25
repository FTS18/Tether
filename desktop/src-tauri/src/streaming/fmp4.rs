const SAMPLE_IS_NON_SYNC_FLAG: u32 = 0x0001_0000;

#[derive(Debug, Clone)]
pub struct Mp4Fragment {
    pub data: Vec<u8>,
    pub is_keyframe: bool,
}

pub fn extract_avc_codec_string(init_segment: &[u8]) -> String {
    if let Some(idx) = find_subslice(init_segment, b"avcC") {
        if idx + 8 <= init_segment.len() {
            return format!(
                "avc1.{:02x}{:02x}{:02x}",
                init_segment[idx + 5],
                init_segment[idx + 6],
                init_segment[idx + 7]
            );
        }
    }
    "avc1.42c01f".to_string()
}

fn find_subslice(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack.windows(needle.len()).position(|w| w == needle)
}

fn read_u32_be(bytes: &[u8], offset: usize) -> Option<u32> {
    let slice = bytes.get(offset..offset + 4)?;
    Some(u32::from_be_bytes([slice[0], slice[1], slice[2], slice[3]]))
}

fn is_moof_keyframe(moof: &[u8]) -> bool {
    let Some(idx) = find_subslice(moof, b"trun") else {
        return false;
    };
    let Some(version_flags) = read_u32_be(moof, idx + 4) else {
        return false;
    };
    let flags = version_flags & 0x00FF_FFFF;
    let mut cursor = idx + 12;
    if flags & 0x00_0001 != 0 {
        cursor += 4;
    }
    if flags & 0x00_0004 != 0 {
        if let Some(first_flags) = read_u32_be(moof, cursor) {
            return (first_flags & SAMPLE_IS_NON_SYNC_FLAG) == 0;
        }
    }
    if flags & 0x00_0400 != 0 {
        if flags & 0x00_0100 != 0 {
            cursor += 4;
        }
        if flags & 0x00_0200 != 0 {
            cursor += 4;
        }
        if let Some(sample_flags) = read_u32_be(moof, cursor) {
            return (sample_flags & SAMPLE_IS_NON_SYNC_FLAG) == 0;
        }
    }
    false
}

#[derive(Default)]
pub struct Fmp4BoxFramer {
    buf: Vec<u8>,
    ftyp: Option<Vec<u8>>,
    init_segment: Option<Vec<u8>>,
    pending_moof: Option<Vec<u8>>,
}

impl Fmp4BoxFramer {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn feed(&mut self, chunk: &[u8]) -> (Option<Vec<u8>>, Vec<Mp4Fragment>) {
        if chunk.is_empty() {
            return (None, Vec::new());
        }
        self.buf.extend_from_slice(chunk);
        let mut new_init = None;
        let mut fragments = Vec::new();

        while self.buf.len() >= 8 {
            let box_size = u32::from_be_bytes([
                self.buf[0],
                self.buf[1],
                self.buf[2],
                self.buf[3],
            ]) as usize;
            if box_size < 8 {
                self.buf.clear();
                break;
            }
            if self.buf.len() < box_size {
                break;
            }
            let box_type = [self.buf[4], self.buf[5], self.buf[6], self.buf[7]];
            let raw: Vec<u8> = self.buf.drain(..box_size).collect();

            match &box_type {
                b"ftyp" => self.ftyp = Some(raw),
                b"moov" => {
                    let mut seg = self.ftyp.clone().unwrap_or_default();
                    seg.extend_from_slice(&raw);
                    self.init_segment = Some(seg.clone());
                    new_init = Some(seg);
                }
                b"moof" => self.pending_moof = Some(raw),
                b"mdat" => {
                    if let Some(moof) = self.pending_moof.take() {
                        let is_key = is_moof_keyframe(&moof);
                        let mut data = moof;
                        data.extend_from_slice(&raw);
                        fragments.push(Mp4Fragment {
                            data,
                            is_keyframe: is_key,
                        });
                    }
                }
                _ => {}
            }
        }

        (new_init, fragments)
    }
}
