// Brings ekho to the made-up world of world.py on Linux. Preloaded into the app
// by scripts/screens-linux.sh, only for the pictures.
//
// Its servers are under example.net, which is this machine here. Its radio is
// a pseudo-terminal: bare-serialport opens a port through bare-pipe, which
// refuses anything that isn't a pipe, serial ports too, so it says it's one.
#define _GNU_SOURCE
#include <dlfcn.h>
#include <netdb.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/sysmacros.h>

int fstat64(int fd, struct stat64 *stat) {
  static int (*real)(int, struct stat64 *);
  if (!real) real = dlsym(RTLD_NEXT, "fstat64");
  int err = real(fd, stat);
  // Pseudo-terminals are devices 136 to 143.
  if (err == 0 && S_ISCHR(stat->st_mode) && major(stat->st_rdev) >= 136 && major(stat->st_rdev) < 144)
    stat->st_mode = (stat->st_mode & ~S_IFMT) | S_IFIFO;
  return err;
}

int isatty(int fd) {
  return 0;
}

int getaddrinfo(const char *host, const char *port, const struct addrinfo *hints, struct addrinfo **found) {
  static int (*real)(const char *, const char *, const struct addrinfo *, struct addrinfo **);
  if (!real) real = dlsym(RTLD_NEXT, "getaddrinfo");
  if (host && strstr(host, ".example.net")) host = "127.0.0.1";
  return real(host, port, hints, found);
}
