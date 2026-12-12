const EVENT_PATH = /^\/events\/[1-9]\d{0,18}$/;

export function authPath(page: '/login' | '/register', destination: string): string {
  return EVENT_PATH.test(destination) ? `${page}?${new URLSearchParams({ returnTo: destination })}` : page;
}

export function eventReturnPath(search: string): string {
  const target = new URLSearchParams(search).get('returnTo');
  return target && EVENT_PATH.test(target) ? target : '/events';
}
