"""Runs a command on a new terminal, which is connected to the stdin and stdout of this script.

The terminal is closed when stdin ends. Exits with the status of the command.
"""

import fcntl
import os
import pty
import select
import struct
import sys
import termios

pid, terminal = pty.fork()

if pid == 0:
    # Before the command starts, which may ask for the size right away.
    fcntl.ioctl(0, termios.TIOCSWINSZ, struct.pack('HHHH', 24, 80, 0, 0))
    os.execvp(sys.argv[1], sys.argv[1:])

inputs = [terminal, 0]

while terminal in inputs:
    for fd in select.select(inputs, [], [])[0]:
        try:
            data = os.read(fd, 65536)
        except OSError:
            # Linux reports EIO when the command has closed the terminal.
            data = b''

        if fd == terminal and data:
            os.write(1, data)
        elif data:
            os.write(terminal, data)
        else:
            inputs.remove(fd)

            if fd == 0:
                os.close(terminal)
                inputs.clear()

status = os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1])
sys.exit(status if status >= 0 else 128 - status)
