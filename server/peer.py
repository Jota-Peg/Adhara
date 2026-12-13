from __future__ import annotations

import ipaddress
import os
import struct

TABLES = (('/proc/net/tcp', 4), ('/proc/net/tcp6', 6))
# ESTABLISHED, FIN_WAIT1 and FIN_WAIT2 include clients that have stopped sending.
CONNECTED = frozenset({'01', '04', '05'})
LISTEN = frozenset({'0A'})
ATTEMPTS = 3


def kernel_address(host: str, port: int, version: int) -> str | None:
    address = ipaddress.ip_address(host.split('%', 1)[0])
    if address.version == 6 and address.ipv4_mapped is not None:
        address = address.ipv4_mapped
    if version == 4:
        if address.version != 4:
            return None
        packed = address.packed
    else:
        packed = address.packed if address.version == 6 else ipaddress.IPv6Address(f'::ffff:{address}').packed
    words = struct.unpack(f'={len(packed) // 4}I', packed)
    return ''.join(f'{word:08X}' for word in words) + f':{port:04X}'


def owners(table: str, local: str, remote: str, states=CONNECTED) -> list[int]:
    """Ignore sockets with no inode. Linux reports UID 0 for them regardless of their original owner."""
    found = []
    needle = f' {local} {remote} '
    at = table.find(needle)
    while at >= 0:
        start = table.rfind('\n', 0, at) + 1
        end = table.find('\n', at)
        fields = table[start:end if end >= 0 else len(table)].split()
        at = table.find(needle, at + 1)
        # sl local remote st tx:rx tr:when retrnsmt uid timeout inode ...
        if len(fields) < 10 or not fields[0].endswith(':') or fields[1] != local or fields[2] != remote:
            continue
        if fields[3] not in states or not fields[7].isdigit() or not fields[9].isdigit() or int(fields[9]) == 0:
            continue
        found.append(int(fields[7]))
    return found


def read_table(path: str) -> str:
    descriptor = os.open(path, os.O_RDONLY | os.O_CLOEXEC)
    try:
        chunks = []
        while chunk := os.read(descriptor, 1 << 20):
            chunks.append(chunk)
    finally:
        os.close(descriptor)
    return b''.join(chunks).decode('ascii', 'replace')


def unmapped_uid(uid_map: str = '/proc/self/uid_map', overflow: str = '/proc/sys/kernel/overflowuid') -> int | None:
    """The same overflow UID can represent several users outside this namespace."""
    try:
        with open(uid_map, encoding='ascii') as handle:
            mapped = sum(int(line.split()[2]) for line in handle if line.strip())
        if mapped >= 0xFFFFFFFF:
            return None
        with open(overflow, encoding='ascii') as handle:
            return int(handle.read())
    except (OSError, ValueError, IndexError):
        return 65534


def peer_uid(client: tuple, server: tuple, tables=TABLES, unmapped=unmapped_uid, states=CONNECTED) -> int | None:
    ambiguous = unmapped()
    for _ in range(ATTEMPTS):
        uids = set()
        for path, version in tables:
            local, remote = kernel_address(client[0], client[1], version), kernel_address(server[0], server[1], version)
            if local is None or remote is None:
                continue
            try:
                uids.update(owners(read_table(path), local, remote, states))
            except OSError:
                continue
        if uids:
            return uids.pop() if len(uids) == 1 and ambiguous not in uids else None
    return None
