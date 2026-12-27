"""Limit memory to 256 MiB and CPU to less than 80% of host capacity."""
import os
from pathlib import Path
import sys

MEMORY = 256 * 1024**2


def limit_resources():
    if sys.platform == 'linux':
        import resource
        cpus = os.sched_getaffinity(0)
        if len(cpus) >= 2:
            os.sched_setaffinity(0, {min(cpus)})
        elif (os.cpu_count() or 1) < 2:
            raise SystemExit('Two logical CPUs are required for the local reader.')
        info = dict(line.split(':', 1) for line in Path('/proc/meminfo').read_text().splitlines())
        available = int(info['MemAvailable'].split()[0]) * 1024
        total = int(info['MemTotal'].split()[0]) * 1024
        cap = min(MEMORY, available - total // 5)
        if cap < 128 * 1024**2:
            raise SystemExit('Insufficient free RAM (20% reserve required).')
        _, hard = resource.getrlimit(resource.RLIMIT_AS)
        resource.setrlimit(resource.RLIMIT_AS, (cap if hard < 0 else min(cap, hard), hard))
    elif sys.platform == 'win32':
        windows_job()
    else:
        raise SystemExit('Supported platforms: Windows and Linux.')


def windows_job():
    import ctypes as c
    from ctypes import wintypes as w

    class Basic(c.Structure):
        _fields_ = [('ProcessTime', c.c_longlong), ('JobTime', c.c_longlong),
                    ('Flags', w.DWORD), ('MinWorking', c.c_size_t), ('MaxWorking', c.c_size_t),
                    ('ActiveProcesses', w.DWORD), ('Affinity', c.c_size_t),
                    ('Priority', w.DWORD), ('Schedule', w.DWORD)]

    class Extended(c.Structure):
        _fields_ = [('Basic', Basic), ('Io', c.c_ulonglong * 6),
                    ('ProcessMemory', c.c_size_t), ('JobMemory', c.c_size_t),
                    ('PeakProcessMemory', c.c_size_t), ('PeakJobMemory', c.c_size_t)]

    class Cpu(c.Structure):
        _fields_ = [('Flags', w.DWORD), ('Rate', w.DWORD)]

    class MemoryStatus(c.Structure):
        _fields_ = [('Length', w.DWORD), ('MemoryLoad', w.DWORD),
                    ('Total', c.c_ulonglong), ('Available', c.c_ulonglong),
                    ('Other', c.c_ulonglong * 5)]

    k = c.WinDLL('kernel32', use_last_error=True)
    k.CreateJobObjectW.argtypes = (c.c_void_p, w.LPCWSTR)
    k.CreateJobObjectW.restype = w.HANDLE
    k.GetCurrentProcess.restype = w.HANDLE
    k.GlobalMemoryStatusEx.argtypes = (c.POINTER(MemoryStatus),)
    k.SetInformationJobObject.argtypes = (w.HANDLE, c.c_int, c.c_void_p, w.DWORD)
    k.AssignProcessToJobObject.argtypes = (w.HANDLE, w.HANDLE)
    k.CloseHandle.argtypes = (w.HANDLE,)
    status = MemoryStatus(c.sizeof(MemoryStatus))
    if not k.GlobalMemoryStatusEx(c.byref(status)):
        raise c.WinError(c.get_last_error())
    cap = min(MEMORY, status.Available - status.Total // 5)
    if cap < 128 * 1024**2:
        raise SystemExit('Insufficient free RAM (20% reserve required).')
    job = k.CreateJobObjectW(None, None)
    if not job:
        raise c.WinError(c.get_last_error())
    memory, cpu = Extended(), Cpu(0x5, 6500)
    memory.Basic.Flags = 0x100
    memory.ProcessMemory = cap
    try:
        if not (k.SetInformationJobObject(job, 9, c.byref(memory), c.sizeof(memory))
                and k.SetInformationJobObject(job, 15, c.byref(cpu), c.sizeof(cpu))
                and k.AssignProcessToJobObject(job, k.GetCurrentProcess())):
            raise c.WinError(c.get_last_error())
    finally:
        k.CloseHandle(job)
