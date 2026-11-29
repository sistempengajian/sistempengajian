/**
 * Utilitas terpusat (SSOT) untuk resolusi nama tampilan santri/pengguna
 * berbasis `nickname` (nama panggilan) dengan fallback aman ke `fullName`,
 * serta disambiguasi otomatis saat terdapat panggilan kembar.
 */

export interface NameComparableUser {
  id?: string | null;
  fullName: string;
  nickname?: string | null;
  displayName?: string | null;
}

/**
 * Mengembalikan nama tampilan yang sudah diselesaikan (`displayName` hasil disambiguasi,
 * atau `nickname`, atau fallback aman ke `fullName`).
 */
export function getDisplayName(
  user: Pick<NameComparableUser, 'fullName' | 'nickname' | 'displayName'> | null | undefined
): string {
  if (!user) return '';
  const resolved = user.displayName?.trim();
  if (resolved) return resolved;
  const nick = user.nickname?.trim();
  if (nick) return nick;
  return user.fullName?.trim() || '';
}

/**
 * Mengembalikan nama tampilan dasar: `nickname` jika tersedia, atau fallback ke `fullName`.
 */
export function getBaseDisplayName(
  user: Pick<NameComparableUser, 'fullName' | 'nickname'> | null | undefined
): string {
  if (!user) return '';
  const nick = user.nickname?.trim();
  if (nick) return nick;
  return user.fullName?.trim() || '';
}

/**
 * Mengembalikan panggilan yang sudah didisambiguasi dengan 1 kata pembeda dari `fullName`
 * apabila terdapat panggilan kembar pada daftar pembanding (misal: `Erina Aska` & `Erina Najwa`).
 */
export function formatDisambiguatedDisplayName(
  target: Pick<NameComparableUser, 'fullName' | 'nickname'>,
  collidingFullNames: string[]
): string {
  const nick = target.nickname?.trim();
  const full = target.fullName?.trim() || '';
  if (!nick) return full;
  if (!full) return nick;

  const normalizedFull = full.toLowerCase();
  const distinctOthers = collidingFullNames
    .map((n) => n.trim())
    .filter((n) => n.length > 0 && n.toLowerCase() !== normalizedFull);

  if (distinctOthers.length === 0) {
    return nick;
  }

  const nickWords = new Set(nick.toLowerCase().split(/\s+/).filter(Boolean));
  const fullTokens = full.split(/\s+/).filter(Boolean);
  const candidateTokens = fullTokens.filter((tok) => !nickWords.has(tok.toLowerCase()));

  if (candidateTokens.length === 0) {
    return nick;
  }

  // Kumpulkan semua kata yang muncul pada nama lengkap pembanding
  const otherWordSets = distinctOthers.map(
    (other) => new Set(other.toLowerCase().split(/\s+/).filter(Boolean))
  );

  // Cari 1 kata pembeda pertama yang tidak muncul di pembanding mana pun
  for (const tok of candidateTokens) {
    const lower = tok.toLowerCase();
    const appearsInAnyOther = otherWordSets.some((ws) => ws.has(lower));
    if (!appearsInAnyOther) {
      return `${nick} ${tok}`;
    }
  }

  // Fallback jika semua kata tunggal juga muncul di pembanding: ambil kata pertama yang tidak ada di semua pembanding
  for (const tok of candidateTokens) {
    const lower = tok.toLowerCase();
    const appearsInAllOthers = otherWordSets.every((ws) => ws.has(lower));
    if (!appearsInAllOthers) {
      return `${nick} ${tok}`;
    }
  }

  // Fallback terakhir: ambil 1 kata kandidat pertama
  return `${nick} ${candidateTokens[0]}`;
}

/**
 * Membangun peta `key -> displayName` untuk sekumpulan pengguna agar panggilan kembar
 * otomatis mendapat 1 kata pembeda dari nama lengkapnya.
 */
export function buildDisambiguatedDisplayNameMap<T extends NameComparableUser>(
  users: T[],
  getKey: (user: T, index: number) => string = (u, idx) => u.id || `${u.fullName}__${idx}`
): Map<string, string> {
  const nickBuckets = new Map<string, Array<{ user: T; key: string }>>();

  users.forEach((user, idx) => {
    const key = getKey(user, idx);
    const nick = user.nickname?.trim();
    if (!nick) return;
    const normNick = nick.toLowerCase();
    const bucket = nickBuckets.get(normNick) || [];
    bucket.push({ user, key });
    nickBuckets.set(normNick, bucket);
  });

  const result = new Map<string, string>();

  users.forEach((user, idx) => {
    const key = getKey(user, idx);
    const nick = user.nickname?.trim();
    if (!nick) {
      result.set(key, user.fullName?.trim() || '');
      return;
    }

    const normNick = nick.toLowerCase();
    const bucket = nickBuckets.get(normNick) || [];
    if (bucket.length <= 1) {
      result.set(key, nick);
      return;
    }

    const otherFullNames = bucket
      .filter((entry) => entry.key !== key)
      .map((entry) => entry.user.fullName);

    result.set(key, formatDisambiguatedDisplayName(user, otherFullNames));
  });

  return result;
}

/**
 * Helper praktis untuk menyelesaikan 1 nama panggilan terhadap daftar pembanding.
 */
export function resolveDisambiguatedDisplayName(
  target: NameComparableUser,
  peers: NameComparableUser[]
): string {
  const nick = target.nickname?.trim();
  if (!nick) return target.fullName?.trim() || '';

  const normNick = nick.toLowerCase();
  const collidingPeers = peers.filter((p) => {
    const pNick = p.nickname?.trim().toLowerCase();
    if (!pNick || pNick !== normNick) return false;
    if (target.id && p.id) return p.id !== target.id;
    return p.fullName.trim().toLowerCase() !== target.fullName.trim().toLowerCase();
  });

  if (collidingPeers.length === 0) return nick;
  return formatDisambiguatedDisplayName(
    target,
    collidingPeers.map((p) => p.fullName)
  );
}

/**
 * Cek apakah query pencarian cocok dengan `fullName` maupun `nickname`.
 */
export function matchesNameQuery(
  user: Pick<NameComparableUser, 'fullName' | 'nickname'>,
  query: string
): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if (user.fullName.toLowerCase().includes(q)) return true;
  if (user.nickname && user.nickname.toLowerCase().includes(q)) return true;
  return false;
}
