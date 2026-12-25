import struct

from app.streaming.fmp4_parser import Fmp4BoxFramer, extract_avc_codec_string


def _box(box_type: bytes, payload: bytes) -> bytes:
    return struct.pack(">I4s", 8 + len(payload), box_type) + payload


def _trun_box(sample_flags: int) -> bytes:
    # version=0, flags=0x000004 (first-sample-flags-present), sample_count=1
    payload = struct.pack(">III", 0x000004, 1, sample_flags)
    return _box(b"trun", payload)


def test_framer_splits_init_and_media_fragments() -> None:
    ftyp = _box(b"ftyp", b"isom")
    avcc = _box(b"avcC", bytes([1, 0x42, 0xE0, 0x1F, 0xFF]))
    moov = _box(b"moov", avcc)
    moof_key = _box(b"moof", _trun_box(0x00000000))
    moof_delta = _box(b"moof", _trun_box(0x00010000))
    mdat_a = _box(b"mdat", b"abcd")
    mdat_b = _box(b"mdat", b"efgh")

    stream = ftyp + moov + moof_key + mdat_a + moof_delta + mdat_b
    framer = Fmp4BoxFramer()

    # Feed in small chunks to verify incremental framing across boundaries.
    got_init = None
    got_frags = []
    for i in range(0, len(stream), 7):
        init_seg, frags = framer.feed(stream[i : i + 7])
        if init_seg is not None:
            got_init = init_seg
        got_frags.extend(frags)

    assert got_init == ftyp + moov
    assert extract_avc_codec_string(got_init) == "avc1.42e01f"
    assert len(got_frags) == 2
    assert got_frags[0].is_keyframe is True
    assert got_frags[0].data == moof_key + mdat_a
    assert got_frags[1].is_keyframe is False
    assert got_frags[1].data == moof_delta + mdat_b
