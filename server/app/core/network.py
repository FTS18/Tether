import ipaddress
import socket

# Virtual adapters created by WSL/Hyper-V/Docker rarely match the phone's Wi-Fi subnet.
_VIRTUAL_SUBNETS = (
    ipaddress.ip_network("172.16.0.0/12"),
    ipaddress.ip_network("169.254.0.0/16"),
)


def _is_preferred_lan_ip(addr: str) -> bool:
    try:
        parsed = ipaddress.ip_address(addr)
    except ValueError:
        return False
    if not isinstance(parsed, ipaddress.IPv4Address):
        return False
    if parsed.is_loopback or not parsed.is_private:
        return False
    return not any(parsed in subnet for subnet in _VIRTUAL_SUBNETS)


def discover_lan_ipv4(port: int) -> list[str]:
    candidates: list[str] = []

    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
            probe.connect(("192.0.2.1", 80))
            primary = probe.getsockname()[0]
            if _is_preferred_lan_ip(primary):
                candidates.append(primary)
    except OSError:
        pass

    try:
        hostname = socket.gethostname()
        for info in socket.getaddrinfo(hostname, port, family=socket.AF_INET):
            ip = str(info[4][0])
            if _is_preferred_lan_ip(ip) and ip not in candidates:
                candidates.append(ip)
    except OSError:
        pass

    if not candidates:
        candidates.append("127.0.0.1")
    return candidates
