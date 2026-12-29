"""Runs a command on a new terminal, which is connected to the stdin and stdout of this script.

It has 80 columns, until stdin contains ESC [ 8 ; rows ; columns t, which is how programs ask a
terminal for another size. The terminal is closed when stdin ends. Exits with the status of the
command.

With --slow before the command, it reads what the command writes only after 100 ms, when a short
command has ended already.
"""

import fcntl
import os
import pty
import re
import select
import signal
import struct
import sys
import termios
import time


def set_size(fd, rows, columns):
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', rows, columns, 0, 0))


command = sys.argv[1:]
slow = command[0] == '--slow'

if slow:
    command.pop(0)

pid, terminal = pty.fork()

if pid == 0:
    # Before the command starts, which may ask for the size right away.
    set_size(0, 24, 80)
    os.execvp(command[0], command)

inputs = [terminal, 0]
status = None

while terminal in inputs:
    for fd in select.select(inputs, [], [])[0]:
        if slow and fd == terminal:
            time.sleep(0.1)

        try:
            data = os.read(fd, 65536)
        except OSError:
            # Linux reports EIO when the command has closed the terminal.
            data = b''

        if fd == terminal and data:
            os.write(1, data)
        elif data:
            for part in re.split(rb'(\x1b\[8;\d+;\d+t)', data):
                size = re.fullmatch(rb'\x1b\[8;(\d+);(\d+)t', part)

                if size:
                    set_size(terminal, int(size[1]), int(size[2]))
                elif part:
                    os.write(terminal, part)
        else:
            inputs.remove(fd)

            if fd == 0:
                # Linux wakes up the readers of the terminal before it hangs up, and a read in
                # between fails with EIO instead of finding the end. A stopped command can't read.
                os.kill(pid, signal.SIGSTOP)
                status = os.waitpid(pid, os.WUNTRACED)[1]
                os.close(terminal)
                inputs.clear()

                if os.WIFSTOPPED(status):
                    os.kill(pid, signal.SIGCONT)
                    status = None

if status is None:
    status = os.waitpid(pid, 0)[1]

status = os.waitstatus_to_exitcode(status)
sys.exit(status if status >= 0 else 128 - status)
