// Only real log files may be tailed: the tail is shown to project members, so any other
// file on the host (.env, keys, databases) must never qualify.
const LOG_FILE_NAME = /\.log(\.\d+)?$/;

export function isLogFilePath(path: string): boolean {
  return path.startsWith('/') && !path.includes('..') && LOG_FILE_NAME.test(path);
}
