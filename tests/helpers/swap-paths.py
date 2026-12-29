"""Keeps swapping two paths, each time in one step: swap-paths.py <a> <b>

Prints a line once that works. Ends right away on a system that can't do it, and otherwise together
with the program that started it.
"""

import ctypes
import os
import sys

a, b = (os.fsencode(path) for path in sys.argv[1:])
libc = ctypes.CDLL(None)

if sys.platform == 'darwin':
    RENAME_SWAP = 2

    def swap():
        return libc.renamex_np(a, b, RENAME_SWAP)
else:
    AT_FDCWD = -100
    RENAME_EXCHANGE = 2

    def swap():
        return libc.renameat2(AT_FDCWD, a, AT_FDCWD, b, RENAME_EXCHANGE)

parent = os.getppid()

if swap() != 0:
    sys.exit('the paths cannot be swapped')

print('swapping', flush=True)

while os.getppid() == parent:
    swap()
