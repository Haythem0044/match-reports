// Vérifie l'article : chaque coup cité doit exister dans la partie.
// (Comme WSC Sport : on compare le texte avec la data pour attraper les inventions.)

const SAN = /\b(O-O-O|O-O|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?[+#]?)(?![\w])/g;

export function verifyArticle(text, match) {
  const played = new Set(match.events.map((e) => e.san.replace(/[+#]/g, '')));
  const cited = [...new Set([...text.matchAll(SAN)].map((m) => m[1]))];
  const unknown = cited.filter((c) => !played.has(c.replace(/[+#]/g, '')));
  return { cited, unknown, ok: unknown.length === 0 };
}
