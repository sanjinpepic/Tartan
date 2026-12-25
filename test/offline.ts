/**
 * Every test runs offline (bunfig.toml preloads this): a request to anything but this machine fails
 * at once, as with no network, so no test waits on somebody's server or passes only when it's quick.
 * A test that needs an answer brings its own (a mock server on localhost, or a fetch of its own).
 */
const real = globalThis.fetch;
const HERE = /^(https?:\/\/(127\.0\.0\.1|localhost|\[::1\])([:/]|$)|data:|file:|blob:)/;

globalThis.fetch = Object.assign(
  async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!HERE.test(url)) throw new TypeError(`offline in tests: ${url.split("?")[0]}`);
    return real(input, init);
  },
  { preconnect: real.preconnect },
);
