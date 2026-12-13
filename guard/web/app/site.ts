// The one app the factory watches today. Run records do not carry the app name yet.
export const TARGET = {
  name: 'elf-orders',
  url: 'https://elf-orders.vercel.app',
  repo: 'https://github.com/anudeep-bonagiri/elf-orders',
};

// A link to a Board task thread, when BOARD_THREAD_URL is set to a template such as
// https://example.com/board/{id}. Read at request time, so a deploy can set it without a code change.
export function boardThreadUrl(id: string): string | undefined {
  const tpl = process.env.BOARD_THREAD_URL?.trim();
  if (!tpl || !tpl.includes('{id}') || !/^https?:\/\//i.test(tpl)) return undefined;
  return tpl.split('{id}').join(encodeURIComponent(id));
}
