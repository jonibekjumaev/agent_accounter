// Mijoz nomlarini bir xil ko'rinishga keltirish (kirill/lotin, imlo farqlari)
const MAP: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "yo", ж: "j", з: "z", и: "i", й: "y",
  к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f",
  х: "x", ц: "s", ч: "ch", ш: "sh", щ: "sh", ъ: "", ы: "i", ь: "", э: "e", ю: "yu", я: "ya",
  ў: "o", қ: "q", ғ: "g", ҳ: "h",
};

export function translit(s: string): string {
  return [...s.toLowerCase()].map((c) => MAP[c] ?? c).join("");
}

/** Taqqoslash kaliti: "Бобомурод" == "бобмурод" == "Bobomurod" */
export function nameKey(s: string): string {
  return translit(s)
    .replace(/[^a-z0-9]/g, "")
    .replace(/[aeiou]/g, "") // unlilar farqini yo'qotish: bobomurod ~ bobmurod
    .replace(/(.)\1+/g, "$1");
}

/** Mavjud mijozlar orasidan eng mosini topadi, bo'lmasa yangi nomni qaytaradi */
export function resolveClient(input: string, known: string[]): string {
  const k = nameKey(input);
  const hit = known.find((n) => nameKey(n) === k);
  return hit ?? input.trim();
}
