/**
 * Definisi Kategori dan Kata Kunci Pengarah Kurikulum
 * Mengacu pada standar kurikulum pembelajaran (Teks Eksak Kolom G).
 */

import { escapeCsvCell } from './analytics-ssot';

export interface CurriculumCategoryDefinition {
  category: string;
  color: string;
  keywords: string[];
}

export const CURRICULUM_CATEGORIES: Record<string, CurriculumCategoryDefinition> = {
  'Hadits & Sunnah': {
    category: 'Hadits & Sunnah',
    color: '#3B82F6',
    keywords: [
      'hadis / hadits / Al-Hadits / Al-Hadis',
      "dalil-dalil / dalil syar'i / hafalan dalil",
      'manqul',
      'musnad',
      'muttasil / muttashil',
      'sanad / bersanad',
      "kitab hadits (Kitabul Kanzil Ummal, Kitabu Janaiz, Kitabud Da'awat, Kitabu Ahkam, Sunan Ibnu Majah, Kitabus Sholah, Kitabul Adab, Kitabu Manasik Wa Jihad)",
      'Sunnah / hadis masnunah',
    ],
  },
  'Doa & Dzikir Harian': {
    category: 'Doa & Dzikir Harian',
    color: '#F59E0B',
    keywords: [
      "Asmaul Husna / Asma'ul Husna (nomor 1 s.d. 99)",
      "doa-doa harian / do'a-do'a harian",
      "doa / do'a (sebelum & sesudah wudhu, masuk/keluar masjid, sebelum/bangun tidur)",
      "doa masnunah / ma'tsur",
      'doa syukur',
      'melafalkan / menghafal doa',
      'mempraktikkan doa dalam aktivitas keseharian',
    ],
  },
  'Fiqih & Ibadah': {
    category: 'Fiqih & Ibadah',
    color: '#8B5CF6',
    keywords: [
      'thaharah / thoharoh / sesuci / kesucian / suci & najis',
      'wudhu',
      'mandi junub / janabah / hadats besar',
      'sholat / shalat (sholat fardhu, sholat sunnah Rawatib, Dhuha, Tahajjud)',
      'puasa (puasa Ramadhan / Romadhon, puasa sunnah, fadhilah puasa)',
      "mahram / mahrom (pembagian kategori mahram, implikasi pergaulan syar'i)",
      'aurat / aurot (menjaga dan menutup aurat sesuai syariat)',
      "dihalalkan / diharamkan (halal & haram, distingsi syar'i)",
      'surga & neraka (ketaatan berbuah surga, maksiat berujung neraka, dosa besar)',
      "faham jama'ah (tahapan perjuangan, 4 pilar syarat keberhasilan, amrin jami')",
      "6 Thobi'at Luhur (jujur, amanah, mujhid muzhid, rukun, kompak, kerjasama yang baik)",
      'adab / tatakrama (bertamu, berpakaian, makan, tidur, menguap, bersin, bergaul, menuntut ilmu, berumah tangga, bermasyarakat, lingkungan kerja)',
      "birrul walidain / berbuat baik kepada kedua orang tua (taat, ta'dhim/takzim, bersyukur, tawaduk, rida, balas budi)",
      'zakat / haji / jenazah / takziah (melayat, empati duka cita)',
    ],
  },
  'Pegon & Literasi': {
    category: 'Pegon & Literasi',
    color: '#EC4899',
    keywords: [
      'Arab Pegon / tulisan Pegon / menulis Pegon (baku dan biasa)',
      'menulis huruf Arab / huruf tunggal hijaiyyah / rangkaian kata / angka Arab',
      'kitab manqul (kelengkapan kitab manqul secara tertib)',
      'PR 13 / PR / pembacaan materi PR',
      'pembacaan / literasi materi taklim',
      'sarana pembelajaran / buku / ruang kelas',
    ],
  },
  "Al-Qur'an & Tahfidz": {
    category: "Al-Qur'an & Tahfidz",
    color: '#10B981',
    keywords: [
      "Al-Qur'an / Al-Qur'anul Karim / ayat suci Al-Qur'an",
      'tartil / membaca tartil / fasih',
      "tajwid (Qolqolah, Iqlab, Idzhar, Idgham Bighunnah/Bilaghunnah, tanda waqaf, Mad, isti'adzah, basmalah)",
      "hafalan surat / hafalan surat-surat Al-Qur'an / surat-surat pendek Juz 30 (An-Nas s.d. An-Naba')",
      "muraja'ah / muroja'ah / mutqin",
      "surat (An-Nas, Al-Falaq, Al-Ikhlas, Al-Baqarah, An-Nisa, Al-Isra', Al-A'raf, Yasin, dll)",
      "tilawati / baca huruf Al-Qur'an / makharijul huruf / huruf ber-sukun",
      "makna Al-Qur'an / tafsir / mengkaji dan memaknai",
    ],
  },
};

/**
 * Mengelompokkan materi ke dalam 5 Bidang Materi Kurikulum berdasarkan kata kunci spesifik
 * pada butir checklist (itemTitle) dan judul materi induk (materialTitle).
 */
export function classifyCurriculumCategory(
  itemTitle: string = '',
  materialTitle: string = '',
  itemDescription: string = '',
  materialDescription: string = ''
): string {
  const matchCategory = (text: string): string | null => {
    if (!text) return null;
    const lower = text.toLowerCase();

    // 1. Kelompok Pegon & Literasi:
    // - Arab Pegon / tulisan Pegon / menulis Pegon (baku dan biasa)
    // - menulis huruf Arab / huruf tunggal hijaiyyah / rangkaian kata / angka Arab
    // - kitab manqul (kelengkapan kitab manqul secara tertib)
    // - PR 13 / PR / pembacaan materi PR
    // - pembacaan / literasi materi taklim
    // - sarana pembelajaran / buku / ruang kelas
    if (
      lower.includes('arab pegon') ||
      lower.includes('tulisan pegon') ||
      lower.includes('menulis pegon') ||
      lower.includes('pegon') ||
      lower.includes('menulis huruf arab') ||
      lower.includes('huruf tunggal hijaiyyah') ||
      lower.includes('huruf tunggal hijaiyah') ||
      lower.includes('rangkaian kata') ||
      lower.includes('angka arab') ||
      lower.includes('menulis arab') ||
      lower.includes('huruf arab') ||
      lower.includes('khot') ||
      lower.includes('tulis') ||
      lower.includes('menulis') ||
      lower.includes('kitab manqul') ||
      lower.includes('kelengkapan kitab manqul') ||
      lower.includes('pr 13') ||
      lower.includes('pr13') ||
      lower.includes('pr-13') ||
      /\bpr\b/i.test(text) ||
      lower.includes('pembacaan materi pr') ||
      lower.includes('materi pr') ||
      lower.includes('literasi materi taklim') ||
      lower.includes('pembacaan materi taklim') ||
      lower.includes('materi taklim') ||
      lower.includes('literasi') ||
      lower.includes('pembacaan') ||
      lower.includes('sarana pembelajaran') ||
      lower.includes('ruang kelas') ||
      lower.includes('buku')
    ) {
      return 'Pegon & Literasi';
    }

    // 2. Kelompok Doa & Dzikir Harian:
    // - Asmaul Husna / Asma'ul Husna (nomor 1 s.d. 99)
    // - doa-doa harian / do'a-do'a harian
    // - doa / do'a (sebelum & sesudah wudhu, masuk/keluar masjid, sebelum/bangun tidur)
    // - doa masnunah / ma'tsur
    // - doa syukur
    // - melafalkan / menghafal doa
    // - mempraktikkan doa dalam aktivitas keseharian
    if (
      lower.includes('asmaul husna') ||
      lower.includes("asma'ul husna") ||
      lower.includes('asmaulhusna') ||
      lower.includes('doa-doa harian') ||
      lower.includes("do'a-do'a harian") ||
      lower.includes('doa harian') ||
      lower.includes("do'a harian") ||
      lower.includes('doa-doa') ||
      lower.includes("do'a-do'a") ||
      lower.includes('doa') ||
      lower.includes("do'a") ||
      lower.includes('dzikir') ||
      lower.includes('dhikr') ||
      lower.includes('wirid') ||
      lower.includes('sebelum & sesudah wudhu') ||
      lower.includes('sebelum dan sesudah wudhu') ||
      lower.includes('masuk/keluar masjid') ||
      lower.includes('masuk masjid') ||
      lower.includes('keluar masjid') ||
      lower.includes('sebelum/bangun tidur') ||
      lower.includes('sebelum tidur') ||
      lower.includes('bangun tidur') ||
      lower.includes('doa masnunah') ||
      lower.includes("ma'tsur") ||
      lower.includes('matsur') ||
      lower.includes('doa syukur') ||
      lower.includes('melafalkan doa') ||
      lower.includes('menghafal doa') ||
      lower.includes('hafalan doa') ||
      lower.includes('mempraktikkan doa') ||
      lower.includes('aktivitas keseharian')
    ) {
      return 'Doa & Dzikir Harian';
    }

    // 3. Kelompok Hadits & Sunnah:
    // - hadis / hadits / Al-Hadits / Al-Hadis
    // - dalil-dalil / dalil syar'i / hafalan dalil
    // - manqul
    // - musnad
    // - muttasil / muttashil
    // - sanad / bersanad
    // - kitab hadits (Kitabul Kanzil Ummal, Kitabu Janaiz, Kitabud Da'awat, Kitabu Ahkam, Sunan Ibnu Majah, Kitabus Sholah, Kitabul Adab, Kitabu Manasik Wa Jihad)
    // - Sunnah / hadis masnunah
    // - 5 Bab / 4 Tali Keimanan / QHJ / Beribadah
    if (
      lower.includes('hadis') ||
      lower.includes('hadits') ||
      lower.includes('hadist') ||
      lower.includes('al-hadits') ||
      lower.includes('al-hadis') ||
      lower.includes('dalil-dalil') ||
      lower.includes("dalil syar'i") ||
      lower.includes('dalil syari') ||
      lower.includes('hafalan dalil') ||
      lower.includes('dalil') ||
      lower.includes('manqul') ||
      lower.includes('musnad') ||
      lower.includes('muttasil') ||
      lower.includes('muttashil') ||
      lower.includes('sanad') ||
      lower.includes('bersanad') ||
      lower.includes('kitab hadits') ||
      lower.includes('kitab hadis') ||
      lower.includes('kanzil ummal') ||
      lower.includes('kitabul kanzil ummal') ||
      lower.includes('kitabu janaiz') ||
      lower.includes('janaiz') ||
      lower.includes("kitabud da'awat") ||
      lower.includes('kitabud daawat') ||
      lower.includes("da'awat") ||
      lower.includes('kitabu ahkam') ||
      lower.includes('sunan ibnu majah') ||
      lower.includes('ibnu majah') ||
      lower.includes('kitabus sholah') ||
      lower.includes('kitabul adab') ||
      lower.includes('kitabu manasik') ||
      lower.includes('manasik wa jihad') ||
      lower.includes('hadis masnunah') ||
      lower.includes('hadits masnunah') ||
      lower.includes('sunnah') ||
      lower.includes('5 bab') ||
      lower.includes('4 tali keimanan') ||
      lower.includes('qhj') ||
      lower.includes("qur'an hadist jama'ah") ||
      lower.includes("qur'an hadits jama'ah") ||
      lower.includes('beribadah') ||
      lower.includes('bukhari') ||
      lower.includes('muslim') ||
      lower.includes('arbain') ||
      lower.includes('sunan')
    ) {
      return 'Hadits & Sunnah';
    }

    // 4. Kelompok Fiqih & Ibadah:
    // - thaharah / thoharoh / sesuci / kesucian / suci & najis
    // - wudhu
    // - mandi junub / janabah / hadats besar
    // - sholat / shalat (sholat fardhu, sholat sunnah Rawatib, Dhuha, Tahajjud)
    // - puasa (puasa Ramadhan / Romadhon, puasa sunnah, fadhilah puasa)
    // - mahram / mahrom (pembagian kategori mahram, implikasi pergaulan syar'i)
    // - aurat / aurot (menjaga dan menutup aurat sesuai syariat)
    // - dihalalkan / diharamkan (halal & haram, distingsi syar'i)
    // - surga & neraka (ketaatan berbuah surga, maksiat berujung neraka, dosa besar)
    // - faham jama'ah (tahapan perjuangan, 4 pilar syarat keberhasilan, amrin jami')
    // - 6 Thobi'at Luhur (jujur, amanah, mujhid muzhid, rukun, kompak, kerjasama yang baik)
    // - adab / tatakrama (bertamu, berpakaian, makan, tidur, menguap, bersin, bergaul, menuntut ilmu, berumah tangga, bermasyarakat, lingkungan kerja)
    // - birrul walidain / berbuat baik kepada kedua orang tua (taat, ta'dhim/takzim, bersyukur, tawaduk, rida, balas budi)
    // - zakat / haji / jenazah / takziah (melayat, empati duka cita)
    if (
      lower.includes('thaharah') ||
      lower.includes('thoharoh') ||
      lower.includes('sesuci') ||
      lower.includes('kesucian') ||
      lower.includes('suci & najis') ||
      lower.includes('suci dan najis') ||
      lower.includes('mensucikan najis') ||
      lower.includes('najis') ||
      lower.includes('wudhu') ||
      lower.includes('berwudhu') ||
      lower.includes('mandi junub') ||
      lower.includes('janabah') ||
      lower.includes('hadats besar') ||
      lower.includes('hadas besar') ||
      lower.includes('hadats') ||
      lower.includes('hadas') ||
      lower.includes('sholat') ||
      lower.includes('shalat') ||
      lower.includes('sholat fardhu') ||
      lower.includes('shalat fardhu') ||
      lower.includes('sholat sunnah') ||
      lower.includes('shalat sunnah') ||
      lower.includes('rawatib') ||
      lower.includes('dhuha') ||
      lower.includes('tahajjud') ||
      lower.includes('tahajud') ||
      lower.includes('puasa') ||
      lower.includes('ramadhan') ||
      lower.includes('romadhon') ||
      lower.includes('fadhilah puasa') ||
      lower.includes('mahram') ||
      lower.includes('mahrom') ||
      lower.includes("pergaulan syar'i") ||
      lower.includes('pergaulan syari') ||
      lower.includes('aurat') ||
      lower.includes('aurot') ||
      lower.includes('menutup aurat') ||
      lower.includes('dihalalkan') ||
      lower.includes('diharamkan') ||
      lower.includes('halal') ||
      lower.includes('haram') ||
      lower.includes('harom') ||
      lower.includes("distingsi syar'i") ||
      lower.includes('distingsi syari') ||
      lower.includes('surga') ||
      lower.includes('neraka') ||
      lower.includes('maksiat') ||
      lower.includes('dosa besar') ||
      lower.includes("faham jama'ah") ||
      lower.includes('faham jamaah') ||
      lower.includes('tahapan perjuangan') ||
      lower.includes('4 pilar syarat keberhasilan') ||
      lower.includes('4 pilar') ||
      lower.includes("amrin jami'") ||
      lower.includes('amrin jami') ||
      lower.includes("6 thobi'at luhur") ||
      lower.includes('6 thobiat luhur') ||
      lower.includes("thobi'at luhur") ||
      lower.includes('thobiat luhur') ||
      lower.includes('jujur') ||
      lower.includes('amanah') ||
      lower.includes('mujhid muzhid') ||
      lower.includes('muzhid') ||
      lower.includes('rukun') ||
      lower.includes('kompak') ||
      lower.includes('kerjasama yang baik') ||
      lower.includes('kerjasama') ||
      lower.includes('adab') ||
      lower.includes('tatakrama') ||
      lower.includes('bertamu') ||
      lower.includes('berpakaian') ||
      lower.includes('makan') ||
      lower.includes('menguap') ||
      lower.includes('bersin') ||
      lower.includes('bergaul') ||
      lower.includes('menuntut ilmu') ||
      lower.includes('berumah tangga') ||
      lower.includes('bermasyarakat') ||
      lower.includes('lingkungan kerja') ||
      lower.includes('birrul walidain') ||
      lower.includes('berbuat baik kepada kedua orang tua') ||
      lower.includes('kedua orang tua') ||
      lower.includes('orang tua') ||
      lower.includes('taat') ||
      lower.includes("ta'dhim") ||
      lower.includes('takzim') ||
      lower.includes('tawaduk') ||
      lower.includes('tawadhu') ||
      lower.includes('balas budi') ||
      lower.includes('zakat') ||
      lower.includes('haji') ||
      lower.includes('jenazah') ||
      lower.includes('takziah') ||
      lower.includes('melayat') ||
      lower.includes('duka cita') ||
      lower.includes('rukun iman') ||
      lower.includes('rukun islam') ||
      lower.includes('ihsan') ||
      lower.includes('syirik') ||
      lower.includes('qodar') ||
      lower.includes('bak dan bab') ||
      lower.includes('bak & bab') ||
      lower.includes('akhlaq tercela') ||
      lower.includes('akhlak tercela') ||
      lower.includes('saudara') ||
      lower.includes('ulil amri') ||
      lower.includes('tetangga') ||
      lower.includes('tamu') ||
      lower.includes('masjid') ||
      lower.includes('alam sekitar') ||
      lower.includes('salam') ||
      lower.includes('boso') ||
      lower.includes('sak det sak nyet') ||
      lower.includes('sak det') ||
      lower.includes('mandiri') ||
      lower.includes('kemandirian') ||
      lower.includes('peralatan makan') ||
      lower.includes('perlengkapan pengajian') ||
      lower.includes('bakti') ||
      lower.includes('akhlak') ||
      lower.includes('akhlaq') ||
      lower.includes('fiqih') ||
      lower.includes('ibadah')
    ) {
      return 'Fiqih & Ibadah';
    }

    // 5. Kelompok Al-Qur'an & Tahfidz:
    // - Al-Qur'an / Al-Qur'anul Karim / ayat suci Al-Qur'an
    // - tartil / membaca tartil / fasih
    // - tajwid (Qolqolah, Iqlab, Idzhar, Idgham Bighunnah/Bilaghunnah, tanda waqaf, Mad, isti'adzah, basmalah)
    // - hafalan surat / hafalan surat-surat Al-Qur'an / surat-surat pendek Juz 30 (An-Nas s.d. An-Naba')
    // - muraja'ah / muroja'ah / mutqin
    // - surat (An-Nas, Al-Falaq, Al-Ikhlas, Al-Baqarah, An-Nisa, Al-Isra', Al-A'raf, Yasin, dll)
    // - tilawati / baca huruf Al-Qur'an / makharijul huruf / huruf ber-sukun
    // - makna Al-Qur'an / tafsir / mengkaji dan memaknai
    if (
      lower.includes("al-qur'an") ||
      lower.includes("al-qur'anul karim") ||
      lower.includes('al-quranul karim') ||
      lower.includes('al-quran') ||
      lower.includes("ayat suci al-qur'an") ||
      lower.includes('ayat suci') ||
      lower.includes("qur'an") ||
      lower.includes('quran') ||
      lower.includes('tartil') ||
      lower.includes('membaca tartil') ||
      lower.includes('fasih') ||
      lower.includes('tajwid') ||
      lower.includes('qolqolah') ||
      lower.includes('iqlab') ||
      lower.includes('idzhar') ||
      lower.includes('idgham') ||
      lower.includes('bighunnah') ||
      lower.includes('bilaghunnah') ||
      lower.includes('tanda waqaf') ||
      lower.includes('waqaf') ||
      lower.includes('mad') ||
      lower.includes("isti'adzah") ||
      lower.includes('istiazah') ||
      lower.includes('basmalah') ||
      lower.includes('hafalan surat') ||
      lower.includes('surat-surat pendek') ||
      lower.includes('juz 30') ||
      lower.includes("muraja'ah") ||
      lower.includes("muroja'ah") ||
      lower.includes('murojaah') ||
      lower.includes('mutqin') ||
      lower.includes('an-nas') ||
      lower.includes('al-falaq') ||
      lower.includes('al-ikhlas') ||
      lower.includes('al-baqarah') ||
      lower.includes('an-nisa') ||
      lower.includes("al-isra'") ||
      lower.includes('al-isra') ||
      lower.includes("al-a'raf") ||
      lower.includes('al-araf') ||
      lower.includes('yasin') ||
      lower.includes('an-naba') ||
      lower.includes('tilawati') ||
      lower.includes("baca huruf al-qur'an") ||
      lower.includes('makharijul huruf') ||
      lower.includes('makhraj') ||
      lower.includes('huruf ber-sukun') ||
      lower.includes('sukun') ||
      lower.includes("makna al-qur'an") ||
      lower.includes('tafsir') ||
      lower.includes('mengkaji dan memaknai') ||
      lower.includes('hijayyah') ||
      lower.includes('hijaiyah') ||
      lower.includes('fatkhah') ||
      lower.includes('fathah') ||
      /\bhal\b|\bhal\.|\bhalaman\b/i.test(text) ||
      lower.includes('surat') ||
      lower.includes('kandungan') ||
      lower.includes('juz') ||
      lower.includes('tilawah') ||
      lower.includes('tahsin') ||
      lower.includes('tahfidz')
    ) {
      return "Al-Qur'an & Tahfidz";
    }

    return null;
  };

  // Prioritas 1: Periksa butir checklist spesifik (itemTitle)
  const fromItemTitle = matchCategory(itemTitle);
  if (fromItemTitle) return fromItemTitle;

  // Prioritas 2: Periksa deskripsi butir checklist (itemDescription)
  const fromItemDesc = matchCategory(itemDescription);
  if (fromItemDesc) return fromItemDesc;

  // Prioritas 3: Periksa judul materi induk (materialTitle)
  const fromMaterialTitle = matchCategory(materialTitle);
  if (fromMaterialTitle) return fromMaterialTitle;

  // Prioritas 4: Periksa deskripsi materi induk (materialDescription)
  const fromMaterialDesc = matchCategory(materialDescription);
  if (fromMaterialDesc) return fromMaterialDesc;

  // Default fallback
  return "Al-Qur'an & Tahfidz";
}

export const EXPORT_RECAP_DOMAIN_KEYS = [
  'BACA_TULIS',
  'HAFALAN',
  'KEILMUAN',
  'FAHAM_AGAMA',
  'PRAKTIK_IBADAH',
  'AKHLAK',
  'ADAB_TATA_KRAMA',
  'KEMANDIRIAN',
] as const;

export type ExportRecapDomainKey = (typeof EXPORT_RECAP_DOMAIN_KEYS)[number];

export const EXPORT_RECAP_DOMAIN_HEADERS: Record<ExportRecapDomainKey, string> = {
  BACA_TULIS: 'BACA TULIS',
  HAFALAN: 'HAFALAN',
  KEILMUAN: 'KEILMUAN',
  FAHAM_AGAMA: 'FAHAM AGAMA',
  PRAKTIK_IBADAH: 'PRAKTIK IBADAH',
  AKHLAK: 'AKHLAK',
  ADAB_TATA_KRAMA: 'ADAB / TATA KRAMA',
  KEMANDIRIAN: 'KEMANDIRIAN',
};

export type ExportGenerusCategoryCode = 'CR' | 'PR' | 'R' | 'PN';

/**
 * Mengklasifikasikan butir capaian kurikulum ke dalam 8 bidang rekap Generus untuk ekspor CSV.
 * Urutan pengecekan disusun untuk menghindari tabrakan kata kunci (mis. Kitabul Adab -> KEILMUAN).
 */
export function classifyExportRecapDomain(
  itemTitle: string = '',
  materialTitle: string = '',
  itemDescription: string = '',
  materialDescription: string = ''
): ExportRecapDomainKey {
  const itemLower = (itemTitle || '').toLowerCase().trim();
  const matLower = (materialTitle || '').toLowerCase().trim();
  const itemDescLower = (itemDescription || '').toLowerCase().trim();
  const matDescLower = (materialDescription || '').toLowerCase().trim();
  const combinedItem = `${itemLower} ${itemDescLower}`;

  // 1. KEMANDIRIAN
  if (
    matLower.includes('kemandirian') ||
    itemLower.includes('kemandirian') ||
    itemLower.includes('keterampilan generus') ||
    matDescLower.includes('kemandirian')
  ) {
    return 'KEMANDIRIAN';
  }

  // 2. AKHLAQUL KARIMAH -> pisah menjadi ADAB / TATA KRAMA vs AKHLAK
  if (matLower.includes('akhlaq') || matLower.includes('akhlak')) {
    if (
      itemLower.includes('tatakrama') ||
      itemLower.includes('tata krama') ||
      itemLower.includes('adab') ||
      itemLower === 'orang tua' ||
      itemLower === 'saudara'
    ) {
      return 'ADAB_TATA_KRAMA';
    }
    return 'AKHLAK';
  }

  // 3. PRAKTIK IBADAH
  if (
    itemLower.includes('praktek ibadah') ||
    itemLower.includes('praktik ibadah') ||
    itemLower.includes('praktik pengamalan') ||
    itemLower.includes('praktek pengamalan') ||
    itemLower.includes('ujian praktik') ||
    itemLower.includes('ujian praktek')
  ) {
    return 'PRAKTIK_IBADAH';
  }

  // 4. FAHAM AGAMA
  if (
    itemLower.includes('aqidah surga dan neraka') ||
    ((itemLower.includes('faham') ||
      itemLower.includes('kefahaman') ||
      itemLower.includes('pemahaman')) &&
      (itemLower.includes('surga') ||
        itemLower.includes('neraka') ||
        itemLower.includes('dosa besar') ||
        itemLower.includes('jama') ||
        itemLower.includes("qur'an") ||
        itemLower.includes('quran')))
  ) {
    return 'FAHAM_AGAMA';
  }

  // 5. HAFALAN
  if (
    itemLower.includes('hafalan') ||
    itemLower.includes("mengulang do'a") ||
    itemLower.includes('mengulang doa') ||
    itemLower.includes('asmaul husna') ||
    itemLower.includes("asma'ul husna") ||
    /^(\d+\.\s*)?do['’]?a\b/.test(itemLower)
  ) {
    return 'HAFALAN';
  }

  // 6. BACA TULIS
  if (
    itemLower.includes('baca huruf') ||
    itemLower.includes('menulis huruf') ||
    itemLower.includes('tilawati') ||
    itemLower.includes('pegon') ||
    itemLower.includes("bacaan al-qur'an") ||
    itemLower.includes('bacaan al qur') ||
    itemLower.includes('bacaan al-quran') ||
    itemLower.includes('tajwid') ||
    itemLower.includes('tahsin') ||
    itemLower.includes('makhorijul') ||
    itemLower.includes('makhraj') ||
    itemLower.includes('hukum bacaan') ||
    matLower.includes('tahsin') ||
    matLower.includes('pegon')
  ) {
    return 'BACA_TULIS';
  }

  // 7. KEILMUAN (termasuk Materi Makna Al-Qur'an & Al-Hadits seperti Kitabul Adab, Fiqih, Sanad)
  if (
    itemLower.includes("materi al-qur'an") ||
    itemLower.includes('materi al qur') ||
    itemLower.includes('materi makna') ||
    itemLower.includes('pemaknaan') ||
    itemLower.includes('materi al-had') ||
    itemLower.includes('materi al had') ||
    itemLower.includes('pembelajaran hadits') ||
    itemLower.includes('pembelajaran hadis') ||
    itemLower.includes('latihan makna') ||
    itemLower.includes('aqidah') ||
    itemLower.includes('rukun iman') ||
    itemLower.includes('rukun islam') ||
    itemLower.includes('thoharoh') ||
    itemLower.includes('thaharah') ||
    itemLower.includes('toharoh') ||
    itemLower.includes('mandi junub') ||
    itemLower.includes('wudhu') ||
    itemLower.includes('sholat') ||
    itemLower.includes('shalat') ||
    itemLower.includes('puasa') ||
    itemLower.includes('mahrom') ||
    itemLower.includes('mahram') ||
    itemLower.includes('aurot') ||
    itemLower.includes('aurat') ||
    itemLower.includes('halal') ||
    itemLower.includes('haram') ||
    itemLower.includes('harom') ||
    itemLower.includes('taat') ||
    itemLower.includes('maksiat') ||
    itemLower.includes('kemurnian ibadah') ||
    itemLower.includes('manqul') ||
    itemLower.includes('musnad') ||
    itemLower.includes('muttasil') ||
    itemLower.includes('muttashil') ||
    itemLower.includes('sanad') ||
    itemLower.includes('pengertian') ||
    itemLower.includes('fiqih') ||
    itemLower.includes('fikih') ||
    matLower.includes('alim') ||
    matLower.includes('faqih') ||
    matLower.includes('fiqih') ||
    matLower.includes('kajian hadits')
  ) {
    return 'KEILMUAN';
  }

  // 8. ADAB / TATA KRAMA & AKHLAK fallback untuk materi umum lainnya
  if (
    combinedItem.includes('tatakrama') ||
    combinedItem.includes('tata krama') ||
    combinedItem.includes('adab') ||
    matLower.includes('adab')
  ) {
    return 'ADAB_TATA_KRAMA';
  }
  if (combinedItem.includes('akhlak') || combinedItem.includes('akhlaq')) {
    return 'AKHLAK';
  }

  return 'KEILMUAN';
}

/**
 * Memetakan jenjang generasi ke 4 kode kategori ekspor generus (`CR`, `PR`, `R`, `PN`).
 */
export function mapGenerationToExportCategory(
  generationCode?: string | null,
  generationName?: string | null
): ExportGenerusCategoryCode {
  const code = (generationCode || '').toUpperCase().trim();
  if (code) {
    if (
      code === 'PAUD' ||
      code.startsWith('TK') ||
      code.startsWith('CB') ||
      code === 'CABERAWIT'
    ) {
      return 'CR';
    }
    if (code.startsWith('PR_') || code === 'PRA_REMAJA') return 'PR';
    if (code.startsWith('R_') || code === 'REMAJA') return 'R';
    if (code.startsWith('MD_') || code === 'MANDIRI') return 'PN';
  }

  const name = (generationName || '').toLowerCase();
  if (name.includes('pra-remaja') || name.includes('pra remaja')) return 'PR';
  if (name.includes('remaja')) return 'R';
  if (name.includes('mandiri') || name.includes('pra-nikah') || name.includes('pra nikah')) {
    return 'PN';
  }
  return 'CR';
}

export function mapGenderToExportLabel(gender?: string | null): 'Lk' | 'Pr' | '-' {
  if (gender === 'MALE') return 'Lk';
  if (gender === 'FEMALE') return 'Pr';
  return '-';
}

export interface ExportRecapMaterialInput {
  id: string;
  title: string;
  description?: string | null;
  checklistItems: Array<{
    id: string;
    itemTitle: string;
    description?: string | null;
  }>;
}

export interface StudentDomainRecapStatValue {
  completed: number;
  target: number;
  percentage10: number | null;
}

export interface ExportRecapProgressEntry {
  checklistItemId: string;
  itemTitle: string;
  itemDescription?: string | null;
  materialId: string;
  materialTitle: string;
  materialDescription?: string | null;
  isCompleted: boolean;
  status: 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED';
  isInSelectedPeriod: boolean;
}

export interface UnifiedCurriculumProgressResult {
  totalTargetItems: number;
  completedItemsCount: number;
  curriculumRate: number;
  categoryTargets: Record<string, number>;
  categoryEarned: Record<string, number>;
  recapDomains: Record<ExportRecapDomainKey, StudentDomainRecapStatValue>;
}

/**
 * Menormalkan judul butir checklist agar variasi penulisan antar bulan/jenjang
 * (seperti nomor urut, "AL Qur'an" vs "Al-Qur'an", "Praktek" vs "Praktik") dapat dicocokkan tanpa duplikasi ganda.
 */
export function normalizeChecklistTopicKey(title: string): string {
  return (title || '')
    .toLowerCase()
    .replace(/^\d+\.\s*/, '')
    .replace(/\bal[\s-]+qur'?an\b/g, 'alquran')
    .replace(/\bal[\s-]+hadis[t]?\b/g, 'alhadits')
    .replace(/\bdo'?a\b/g, 'doa')
    .replace(/\bthoharoh|toharoh|thaharah\b/g, 'thaharah')
    .replace(/\bpraktek\b/g, 'praktik')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function resolveProgressWeight(
  entry: Pick<ExportRecapProgressEntry, 'isCompleted' | 'status'> | undefined,
  inProgressWeight: number
): number {
  if (!entry) return 0;
  if (entry.isCompleted || entry.status === 'COMPLETED') return 1;
  if (entry.status === 'IN_PROGRESS') return inProgressWeight;
  return 0;
}

/**
 * Engine terpadu (SSOT) untuk menghitung baik ketuntasan 5 kategori kurikulum dashboard `/analisis`
 * maupun rekap 8 bidang Generus untuk ekspor CSV:
 * - Penyebut (`target`) dikunci pada materi target jenjang asli santri (tidak digandakan oleh sesi lintas jenjang).
 * - Butir `COMPLETED` bernilai `1`, `IN_PROGRESS` bernilai `inProgressWeight` (default `0.5`, Skenario S2).
 * - Capaian periode terpilih dari luar target (lintas jenjang/bulan) tetap dikreditkan tanpa double-counting.
 */
export function computeStudentMaterialProgressBreakdown(
  targetMaterials: ExportRecapMaterialInput[],
  progressEntries: ExportRecapProgressEntry[],
  inProgressWeight: number = 0.5
): UnifiedCurriculumProgressResult {
  const progressByItemId = new Map<string, ExportRecapProgressEntry>();
  for (const p of progressEntries) {
    const existing = progressByItemId.get(p.checklistItemId);
    if (!existing || resolveProgressWeight(p, inProgressWeight) > resolveProgressWeight(existing, inProgressWeight)) {
      progressByItemId.set(p.checklistItemId, p);
    }
  }

  interface TargetSlot {
    itemId: string;
    domain: ExportRecapDomainKey;
    category5: string;
    normTopic: string;
    earned: number;
  }

  const slots: TargetSlot[] = [];
  const seenMatIds = new Set<string>();
  const targetItemIds = new Set<string>();
  const targetNormTopicsByDomain: Record<ExportRecapDomainKey, Set<string>> = {
    BACA_TULIS: new Set(),
    HAFALAN: new Set(),
    KEILMUAN: new Set(),
    FAHAM_AGAMA: new Set(),
    PRAKTIK_IBADAH: new Set(),
    AKHLAK: new Set(),
    ADAB_TATA_KRAMA: new Set(),
    KEMANDIRIAN: new Set(),
  };

  for (const mat of targetMaterials) {
    if (!mat || seenMatIds.has(mat.id)) continue;
    seenMatIds.add(mat.id);

    for (const chk of mat.checklistItems) {
      if (!chk || targetItemIds.has(chk.id)) continue;
      targetItemIds.add(chk.id);

      const domain = classifyExportRecapDomain(
        chk.itemTitle,
        mat.title,
        chk.description || '',
        mat.description || ''
      );
      const category5 = classifyCurriculumCategory(
        chk.itemTitle,
        mat.title,
        chk.description || '',
        mat.description || ''
      );
      const normTopic = normalizeChecklistTopicKey(chk.itemTitle);
      targetNormTopicsByDomain[domain].add(normTopic);

      const prog = progressByItemId.get(chk.id);
      const earned = resolveProgressWeight(prog, inProgressWeight);
      slots.push({
        itemId: chk.id,
        domain,
        category5,
        normTopic,
        earned,
      });
    }
  }

  // Deduplikasi capaian tambahan di periode terpilih per (domain, normTopic) agar tidak terhitung ganda
  const extraTopicCreditMap = new Map<
    string,
    { domain: ExportRecapDomainKey; normTopic: string; weight: number }
  >();
  for (const p of progressEntries) {
    if (!p.isInSelectedPeriod || targetItemIds.has(p.checklistItemId)) continue;
    const weight = resolveProgressWeight(p, inProgressWeight);
    if (weight <= 0) continue;

    const domain = classifyExportRecapDomain(
      p.itemTitle,
      p.materialTitle,
      p.itemDescription || '',
      p.materialDescription || ''
    );
    const normTopic = normalizeChecklistTopicKey(p.itemTitle);
    const key = `${domain}::${normTopic}`;
    const prev = extraTopicCreditMap.get(key);
    if (!prev || weight > prev.weight) {
      extraTopicCreditMap.set(key, { domain, normTopic, weight });
    }
  }

  // Tahap 2a: Cocokkan capaian tambahan bertopik sama pada slot target dengan judul setara yang masih terbuka
  // Tahap 2b: Untuk topik lintas jenjang yang berbeda nama di dalam bidang yang sama, isi slot terbuka pada bidang tsb
  const domainFallbackOnlyEarned: Record<ExportRecapDomainKey, number> = {
    BACA_TULIS: 0,
    HAFALAN: 0,
    KEILMUAN: 0,
    FAHAM_AGAMA: 0,
    PRAKTIK_IBADAH: 0,
    AKHLAK: 0,
    ADAB_TATA_KRAMA: 0,
    KEMANDIRIAN: 0,
  };
  const domainFallbackOnlyTarget: Record<ExportRecapDomainKey, number> = {
    BACA_TULIS: 0,
    HAFALAN: 0,
    KEILMUAN: 0,
    FAHAM_AGAMA: 0,
    PRAKTIK_IBADAH: 0,
    AKHLAK: 0,
    ADAB_TATA_KRAMA: 0,
    KEMANDIRIAN: 0,
  };

  for (const extra of extraTopicCreditMap.values()) {
    const exactTopicSlots = slots.filter(
      (s) => s.domain === extra.domain && s.normTopic === extra.normTopic
    );

    if (exactTopicSlots.length > 0) {
      const openSlot = exactTopicSlots.find((s) => s.earned < 1);
      if (openSlot && extra.weight > openSlot.earned) {
        openSlot.earned = extra.weight;
      }
      // Jika topik bernilai sama sudah tuntas di target asli, jangan limpahkan ke topik lain yang berbeda judul
      continue;
    }

    const domainSlots = slots.filter((s) => s.domain === extra.domain);
    if (domainSlots.length > 0) {
      const openDomainSlot = domainSlots.find((s) => s.earned < 1);
      if (openDomainSlot && extra.weight > openDomainSlot.earned) {
        openDomainSlot.earned = extra.weight;
      }
    } else {
      // Jenjang asli memang belum memiliki target di bidang ini (mis. PAUD/TK A di kelas gabungan)
      domainFallbackOnlyTarget[extra.domain] += 1;
      domainFallbackOnlyEarned[extra.domain] += extra.weight;
    }
  }

  const categoryTargets: Record<string, number> = {};
  const categoryEarned: Record<string, number> = {};
  const domainTargets: Record<ExportRecapDomainKey, number> = {
    BACA_TULIS: 0,
    HAFALAN: 0,
    KEILMUAN: 0,
    FAHAM_AGAMA: 0,
    PRAKTIK_IBADAH: 0,
    AKHLAK: 0,
    ADAB_TATA_KRAMA: 0,
    KEMANDIRIAN: 0,
  };
  const domainEarned: Record<ExportRecapDomainKey, number> = {
    BACA_TULIS: 0,
    HAFALAN: 0,
    KEILMUAN: 0,
    FAHAM_AGAMA: 0,
    PRAKTIK_IBADAH: 0,
    AKHLAK: 0,
    ADAB_TATA_KRAMA: 0,
    KEMANDIRIAN: 0,
  };

  let totalEarned = 0;
  for (const s of slots) {
    totalEarned += s.earned;
    categoryTargets[s.category5] = (categoryTargets[s.category5] || 0) + 1;
    categoryEarned[s.category5] = (categoryEarned[s.category5] || 0) + s.earned;
    domainTargets[s.domain] += 1;
    domainEarned[s.domain] += s.earned;
  }

  const totalTargetItems = slots.length;
  const curriculumRate =
    totalTargetItems > 0
      ? Math.min(100, Math.round((totalEarned / totalTargetItems) * 100))
      : 0;

  const recapDomains = {} as Record<ExportRecapDomainKey, StudentDomainRecapStatValue>;
  for (const key of EXPORT_RECAP_DOMAIN_KEYS) {
    const t = domainTargets[key] > 0 ? domainTargets[key] : domainFallbackOnlyTarget[key];
    const comp = domainTargets[key] > 0 ? domainEarned[key] : domainFallbackOnlyEarned[key];
    recapDomains[key] = {
      completed: comp,
      target: t,
      percentage10: roundToTenPercent(comp, t),
    };
  }

  return {
    totalTargetItems,
    completedItemsCount: Math.min(totalTargetItems, Math.round(totalEarned)),
    curriculumRate,
    categoryTargets,
    categoryEarned,
    recapDomains,
  };
}

/**
 * Wrapper helper untuk membangun `recapDomains` 8 bidang Generus.
 */
export function buildStudentExportRecapDomains(
  targetMaterials: ExportRecapMaterialInput[],
  progressInput: Set<string> | ExportRecapProgressEntry[],
  inProgressWeight: number = 0.5
): Record<ExportRecapDomainKey, StudentDomainRecapStatValue> {
  const entries: ExportRecapProgressEntry[] =
    progressInput instanceof Set
      ? targetMaterials.flatMap((mat) =>
          mat.checklistItems
            .filter((ci) => progressInput.has(ci.id))
            .map((ci) => ({
              checklistItemId: ci.id,
              itemTitle: ci.itemTitle,
              itemDescription: ci.description || null,
              materialId: mat.id,
              materialTitle: mat.title,
              materialDescription: mat.description || null,
              isCompleted: true,
              status: 'COMPLETED' as const,
              isInSelectedPeriod: true,
            }))
        )
      : progressInput;

  return computeStudentMaterialProgressBreakdown(
    targetMaterials,
    entries,
    inProgressWeight
  ).recapDomains;
}

/**
 * Menghitung persentase ketuntasan dibulatkan ke kelipatan 10 terdekat (`0..100`),
 * dengan batas bawah `10` apabila `completed > 0`, atau `null` bila `target === 0` (pada ekspor CSV nilai `0` dan `null` ditampilkan sebagai `Pilih`).
 */
export function roundToTenPercent(completed: number, target: number): number | null {
  if (target <= 0) return null;
  if (completed <= 0) return 0;
  const rawPct = (Math.min(completed, target) / target) * 100;
  const rounded = Math.round(rawPct / 10) * 10;
  return Math.min(100, Math.max(10, rounded));
}

export interface GenerusCsvStudentRowInput {
  studentId: string;
  fullName: string;
  gender: string;
  generationCode?: string | null;
  generationName?: string | null;
  className?: string | null;
  recapDomains?: Record<ExportRecapDomainKey, StudentDomainRecapStatValue>;
}

/**
 * Menghasilkan konten CSV (UTF-8 BOM, header langsung di baris 1) dengan format rekap 12 kolom Generus:
 * NO, NAMA GENERUS, JENIS KELAMIN, KATEGORI, BACA TULIS, HAFALAN, KEILMUAN, FAHAM AGAMA, PRAKTIK IBADAH, AKHLAK, ADAB / TATA KRAMA, KEMANDIRIAN.
 */
export function buildGenerusRecapCsvContent(
  students: GenerusCsvStudentRowInput[],
  formatStudentName: (fullName: string) => string = (name) => name
): string {
  const uniqueStudents = Array.from(
    new Map(students.map((s) => [s.studentId, s])).values()
  );

  const headers = [
    'NO',
    'NAMA GENERUS',
    'JENIS KELAMIN',
    'KATEGORI',
    ...EXPORT_RECAP_DOMAIN_KEYS.map((key) => EXPORT_RECAP_DOMAIN_HEADERS[key]),
  ];

  const rows = uniqueStudents.map((student, idx) => {
    const genderLabel = mapGenderToExportLabel(student.gender);
    const categoryLabel = mapGenerationToExportCategory(
      student.generationCode,
      student.generationName || student.className
    );
    const domainCells = EXPORT_RECAP_DOMAIN_KEYS.map((domainKey) => {
      const stat = student.recapDomains?.[domainKey];
      if (!stat || stat.percentage10 === null || stat.percentage10 <= 0) {
        return escapeCsvCell('Pilih');
      }
      return escapeCsvCell(`${stat.percentage10}%`);
    });

    return [
      idx + 1,
      escapeCsvCell(formatStudentName(student.fullName)),
      escapeCsvCell(genderLabel),
      escapeCsvCell(categoryLabel),
      ...domainCells,
    ].join(',');
  });

  return '\uFEFF' + [headers.map((h) => escapeCsvCell(h)).join(','), ...rows].join('\r\n');
}
