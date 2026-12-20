/** "GÜVENLİK", "güvenlik" and "guvenlik" all become the same text. */
const fold = (text: string) =>
  text.toLocaleLowerCase("tr").replaceAll("ı", "i").normalize("NFD").replace(/\p{M}/gu, "");

/** Whether text contains every word of query, in any order. */
export function matches(text: string, query: string): boolean {
  const folded = fold(text);
  return fold(query).split(/\s+/).every((word) => folded.includes(word));
}
