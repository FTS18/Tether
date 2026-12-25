import struct
from dataclasses import dataclass

_SAMPLE_IS_NON_SYNC_FLAG = 0x00010000


@dataclass(frozen=True)
class Mp4Fragment:
    data: bytes
    is_keyframe: bool


def extract_avc_codec_string(init_segment: bytes) -> str:
    idx = init_segment.find(b"avcC")
    if idx != -1 and idx + 8 <= len(init_segment):
        profile, compat, level = init_segment[idx + 5], init_segment[idx + 6], init_segment[idx + 7]
        return f"avc1.{profile:02x}{compat:02x}{level:02x}"
    return "avc1.42e01f"


def _is_moof_keyframe(moof_bytes: bytes) -> bool:
    idx = moof_bytes.find(b"trun")
    if idx == -1 or idx + 16 > len(moof_bytes):
        return False
    version_flags = struct.unpack(">I", moof_bytes[idx + 4 : idx + 8])[0]
    flags = version_flags & 0x00FFFFFF
    cursor = idx + 12  # skip box header (4), type (4), version/flags (4), sample_count (4)
    if flags & 0x000001:  # data-offset-present
        cursor += 4
    if (flags & 0x000004) and cursor + 4 <= len(moof_bytes):  # first-sample-flags-present
        first_flags: int = struct.unpack(">I", moof_bytes[cursor : cursor + 4])[0]
        return (first_flags & _SAMPLE_IS_NON_SYNC_FLAG) == 0
    if flags & 0x000400:  # sample-flags-present
        if flags & 0x000100:  # sample-duration-present
            cursor += 4
        if flags & 0x000200:  # sample-size-present
            cursor += 4
        if cursor + 4 <= len(moof_bytes):
            sample_flags: int = struct.unpack(">I", moof_bytes[cursor : cursor + 4])[0]
            return (sample_flags & _SAMPLE_IS_NON_SYNC_FLAG) == 0
    return False


class Fmp4BoxFramer:
    """Incrementally frames raw fragmented MP4 bytes into init and moof+mdat segments."""

    def __init__(self) -> None:
        self._buffer = bytearray()
        self._ftyp: bytes | None = None
        self._init_segment: bytes | None = None
        self._pending_moof: bytes | None = None

    @property
    def init_segment(self) -> bytes | None:
        return self._init_segment

    def feed(self, chunk: bytes) -> tuple[bytes | None, list[Mp4Fragment]]:
        if not chunk:
            return None, []
        self._buffer.extend(chunk)
        new_init: bytes | None = None
        fragments: list[Mp4Fragment] = []

        while len(self._buffer) >= 8:
            box_size, box_type = struct.unpack(">I4s", self._buffer[:8])
            if box_size < 8:
                # Stream lost alignment; drop buffer to recover cleanly.
                self._buffer.clear()
                break
            if len(self._buffer) < box_size:
                break

            raw_box = bytes(self._buffer[:box_size])
            del self._buffer[:box_size]

            if box_type == b"ftyp":
                self._ftyp = raw_box
            elif box_type == b"moov":
                prefix = self._ftyp or b""
                self._init_segment = prefix + raw_box
                new_init = self._init_segment
            elif box_type == b"moof":
                self._pending_moof = raw_box
            elif box_type == b"mdat" and self._pending_moof is not None:
                is_key = _is_moof_keyframe(self._pending_moof)
                fragments.append(Mp4Fragment(data=self._pending_moof + raw_box, is_keyframe=is_key))
                self._pending_moof = None

        return new_init, fragments
