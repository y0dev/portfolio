---
title: "Debugging PolarFire SoC with GDB"
slug: debugging-polarfire-soc-with-gdb
type: note
date: "November 16, 2026"
description: "Steps for launching OpenOCD, connecting GDB, and troubleshooting common JTAG/FlashPro6 issues on PolarFire SoC using SoftConsole on Windows."
tags: ["Technology", "Embedded", "PolarFire SoC"]
image:
  name: images/icons/embedded-mcu.png
  alt: "embedded-mcu-img"
---

## Topic: GDB Debugging on PolarFire SoC

**Date:** 11/17/2026
**Source:** Personal debugging notes / SoftConsole workflow

---

## Key Points

- OpenOCD must be running before GDB can attach — it bridges JTAG (FlashPro6) to GDB's remote protocol
- The device must be explicitly set via `-c "set DEVICE MPFS"` when launching OpenOCD
- OpenOCD listens on three ports: **3333** (GDB), **4444** (telnet), **6666** (TCL)
- PolarFire SoC has 5 harts (E51 + 4× U54); GDB sees each as a separate thread
- GDB must be launched with RISC-V arch flags — the SoftConsole-bundled binary is pre-configured

---

## Initial Check

Before starting, ensure the SoftConsole install directory is on your PATH so the OpenOCD and GDB binaries resolve without full paths:

```bat
set PATH=C:\Microchip\SoftConsole-v6.5\openocd\bin;%PATH%
set PATH=C:\Microchip\SoftConsole-v6.5\riscv-unknown-elf-gcc\bin;%PATH%
```

---

## Step 1 — Launch OpenOCD

OpenOCD is the JTAG bridge. It must be started first. Use the binary bundled with SoftConsole so the board config files are on the path.

On Windows:

```bat
"C:\Microchip\SoftConsole-v6.5\openocd\bin\openocd.exe" ^
  -c "set DEVICE MPFS" ^
  -s "C:\Microchip\SoftConsole-v6.5\openocd\share\openocd\scripts" ^
  -f board/microsemi-riscv.cfg
```

On Linux / macOS:

```bash
<SoftConsolePath>/openocd/bin/openocd \
  -c "set DEVICE MPFS" \
  --file board/microsemi-riscv.cfg
```

Once running you should see:

```text
Info : Listening on port 3333 for gdb connections
Info : Listening on port 4444 for telnet connections
Info : Listening on port 6666 for tcl connections
```

Leave this terminal open — OpenOCD must stay running while GDB is attached.

---

## Step 2 — Connect with GDB

Open a second terminal and launch the RISC-V GDB client from SoftConsole with the required arch flags:

```bash
<SoftConsolePath>/riscv-unknown-elf-gcc/bin/riscv64-unknown-elf-gdb \
  -ex "set mem inaccessible-by-default off" \
  -ex "set $target_riscv=1" \
  -ex "set arch riscv:rv64" \
  your-project.elf
```

Inside the GDB prompt, connect to OpenOCD and halt the target:

```gdb
target remote localhost:3333
monitor reset halt
load
break main
continue
```

## What each GDB flag does

| Flag | Purpose |
| --- | --- |
| `set mem inaccessible-by-default off` | Allows reading any memory address without an explicit memory map |
| `set $target_riscv=1` | Tells GDB this is a RISC-V target |
| `set arch riscv:rv64` | Sets the architecture to 64-bit RISC-V |

---

## Using SoftConsole (GUI Path)

SoftConsole wraps the above automatically via its debug launch configurations.

1. Open **Run → Debug Configurations**
2. Select or duplicate a **GDB OpenOCD Debugging** entry
3. Under **Debugger**, confirm the OpenOCD config is set to `board/microsemi-riscv.cfg` with `-c "set DEVICE MPFS"`
4. Click **Debug** — SoftConsole starts OpenOCD, launches GDB with the correct flags, and halts at `main()`

---

## Essential GDB Commands

## Breakpoints & Watchpoints

```gdb
break main                       # software breakpoint at main
break uart.c:42                  # break at file:line
hbreak hart1_u54_1_irq_handler   # hardware breakpoint (use sparingly — limited per hart)
watch g_rx_buffer                # halt on write to variable
rwatch g_rx_buffer               # halt on read
info breakpoints                 # list all
delete 2                         # remove breakpoint #2
```

## Stepping

```gdb
continue    # (c) run until next breakpoint
step        # (s) step into function calls
next        # (n) step over function calls
finish      # run to end of current function
stepi       # step one machine instruction
```

## Inspecting State

```gdb
info registers                   # all registers
info registers a0 a1 ra sp       # specific registers
x/16xw 0x60030000                # 16 words (hex) from address
x/4bx &g_rx_buffer               # 4 bytes from variable address
print g_uart                     # print variable value
print/x g_uart.hw_reg            # print in hex
backtrace                        # (bt) call stack
frame 2                          # switch to stack frame 2
```

## Writing Memory

```gdb
set *((int*)0x60030004)=0xFFFF0001    # write 32-bit value to address
```

## Loading a Binary to Memory

```gdb
restore logo.bin binary 0x60038000 0 0x10000
```

This loads `logo.bin` to address `0x60038000`, offset 0, up to 64 KB.

## Hart / Thread Switching

PolarFire SoC harts appear as GDB threads:

```gdb
info threads          # list all harts
thread 2              # switch to hart 1 (U54_1)
thread apply all bt   # backtrace for every hart
```

---

## Memory Map Quick Reference

| Region | Base Address | Notes |
| --- | --- | --- |
| eNVM | `0x2030_0000` | 128 KB, non-volatile |
| LIM | `0x0800_0000` | 256 KB, closest to E51 |
| DTIM | `0x0100_0000` | 8 KB data-tightly-coupled memory |
| DDR Low | `0x8000_0000` | Available after DDR training |
| Periph | `0x2000_0000` | MSS peripheral base |

---

## Common Issues

## GDB connects but target won't halt

- Run `monitor reset halt` immediately after `target remote localhost:3333`
- Ensure the FPGA is programmed — an unprogrammed PL can prevent the debug subsystem from coming up

## OpenOCD fails to connect to FlashPro6 (Windows)

OpenOCD prints errors like `Error: unable to open MPSSE device` or `no device found` and exits immediately. Work through these in order:

## 1. Check the USB connection

Unplug and replug the FlashPro6 and confirm the LED is on. Try a different USB port or cable.

## 2. Kill stale OpenOCD processes

A previous SoftConsole or command-line session may still hold the USB device. Open PowerShell or cmd:

```bat
taskkill /IM openocd.exe /F
```

Then re-run OpenOCD.

## 3. Verify the FlashPro6 driver in Device Manager

Open Device Manager (`Win + X → Device Manager`) and look under
**Libusb-win32 devices** or
**Universal Serial Bus devices** for the FlashPro6. If it shows a yellow warning:

- Right-click → **Update driver → Browse my computer → Let me pick** → select **Microchip FlashPro6** (installed with SoftConsole)
- If the driver is missing entirely, re-run the SoftConsole installer and ensure the FlashPro driver component is checked

## 4. Port 3333 already in use

If OpenOCD starts but immediately says `Error: couldn't bind tcl to socket`, another process holds port 3333. In PowerShell:

```powershell
netstat -ano | findstr :3333
taskkill /PID <pid> /F
```

## 5. Wrong config file path

`board/microsemi-riscv.cfg` is relative and resolves against OpenOCD's scripts directory. If you get `Can't open board/microsemi-riscv.cfg`, add the `-s` search path explicitly:

```bat
"C:\Microchip\SoftConsole-v6.5\openocd\bin\openocd.exe" ^
  -c "set DEVICE MPFS" ^
  -s "C:\Microchip\SoftConsole-v6.5\openocd\share\openocd\scripts" ^
  -f board/microsemi-riscv.cfg
```

## Breakpoint in Flash-mapped code not hitting

- SoftConsole defaults to software breakpoints; Flash is read-only
- Switch to hardware breakpoints: `hbreak` (limit: 2–4 per hart)

## All harts stuck / RCU stall in GDB output

- Usually means the PL bitstream was never loaded
- Confirm PL is programmed via FlashPro Express before attaching GDB

## Semihosting output not appearing

- Semihosting requires a debugger attached; `printf` will hang without one
- Disable semihosting for release builds with `-specs=nosys.specs`

---

## Questions & Clarifications

- Does OpenOCD support all 5 harts simultaneously on the PolarFire SoC?
- What is the hardware breakpoint limit per hart on the E51 vs U54?
- Can watchpoints be set on peripheral MMIO registers?
- Is there a `.gdbinit` template for PolarFire SoC that automates the connection steps?

---

## Action Items / Next Steps

- Create a `.gdbinit` script that automates `target remote`, `reset halt`, and `load` on connect
- Test `thread apply all info registers` to capture a full multi-hart snapshot
- Confirm semihosting behavior in LIM vs DDR build configurations
- Document USB passthrough steps for FlashPro6 on WSL2

---

## Summary

Debugging PolarFire SoC with GDB is a two-step process: OpenOCD first, then GDB. OpenOCD bridges the FlashPro6 JTAG connection and exposes it on port 3333. GDB connects to that port using `target remote localhost:3333`, with RISC-V-specific flags set either manually or via SoftConsole's launch configuration. The most common pitfalls are a missing `monitor reset halt` after connecting and an unprogrammed PL bitstream causing the debug subsystem to stall.

---

Solus Christus
