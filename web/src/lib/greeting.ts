// The name to greet someone by: "Dear Tolu", but "Dear Mr & Mrs Okonkwo",
// "Dear Chief Adebayo" and "Dear Okafor Family" — never "Dear Mr".
const TITLES = new Set([
  'mr', 'mrs', 'ms', 'miss', 'mx', 'dr', 'prof', 'professor', 'chief', 'sir', 'lady', 'dame',
  'rev', 'revd', 'reverend', 'pastor', 'pst', 'bishop', 'apostle', 'evang', 'evangelist',
  'deacon', 'deaconess', 'elder', 'imam', 'alhaji', 'alhaja', 'hajia', 'mallam', 'engr', 'arc',
  'barr', 'hon', 'oba', 'olori', 'prince', 'princess', 'king', 'queen', 'capt', 'col', 'gen',
  'major', 'lt', 'aunty', 'auntie', 'uncle', 'mama', 'papa', 'baba',
]);

const isTitle = (word: string): boolean => TITLES.has(word.toLowerCase().replace(/\.$/, ''));

export function greetingName(name: string | null | undefined): string {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean);
  // "The Okafor Family" reads as "Dear Okafor Family".
  if (words.length > 1 && words[0].toLowerCase() === 'the') return words.slice(1).join(' ');
  if (!words.length) return '';
  const whole = words.join(' ');
  // A couple or family, or someone written with a title: use the whole name.
  if (/&|\+/.test(whole) || words.some((w) => w.toLowerCase() === 'and') || isTitle(words[0])) {
    return whole;
  }
  return words[0];
}
