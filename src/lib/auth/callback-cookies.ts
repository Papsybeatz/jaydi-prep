import type { CookieOptions } from "@supabase/ssr";

export type CallbackCookie = { name: string; value: string };

export type CallbackCookieSet = {
  name: string;
  value: string;
  options?: CookieOptions;
};

export interface CallbackCookieReader {
  getAll(): CallbackCookie[];
}

export interface CallbackCookieWriter {
  set(name: string, value: string, options?: CookieOptions): unknown;
}

/**
 * Bridges a request cookie store and a response cookie store into the shape
 * `@supabase/ssr` expects. Keeping this pure (no Next imports) lets the
 * success path be unit tested: `setAll` must write onto the redirect Response,
 * otherwise the freshly created session would be dropped.
 */
export function createCallbackCookieAdapter(
  reader: CallbackCookieReader,
  writer: CallbackCookieWriter,
) {
  return {
    getAll() {
      return reader.getAll();
    },
    setAll(cookiesToSet: CallbackCookieSet[]) {
      cookiesToSet.forEach(({ name, value, options }) => {
        writer.set(name, value, options);
      });
    },
  };
}
