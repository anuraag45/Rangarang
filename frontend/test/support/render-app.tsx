import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { App } from '../../src/App';

/**
 * Renders the whole app at `path`, as a browser would after navigating there.
 * Pass `advanceTimers` (e.g. vi.advanceTimersByTime) when the test controls the clock.
 */
export function renderApp(path: string, options: { advanceTimers?: (ms: number) => unknown } = {}) {
  const user = userEvent.setup(options.advanceTimers ? { advanceTimers: options.advanceTimers } : {});
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
  return { user };
}
