import Link from 'next/link';

export const metadata = { title: 'Ketentuan Layanan' };

const pasal = [
  ['Penggunaan yang dilarang', 'Menambang kripto, DDoS, spam, phishing, penipuan, malware, pemindaian atau peretasan, konten ilegal, proxy/VPN publik, dan upaya mengakses data milik orang lain.'],
  ['Pemakaian wajar', 'Tidak ada jatah tetap, tetapi resource dipakai bersama. Server yang memakai CPU, RAM, disk, atau jaringan secara berlebihan boleh dimatikan.'],
  ['Hak admin', 'Admin boleh mematikan atau menghapus server, subdomain, dan akun yang mencurigakan atau melanggar, kapan saja dan tanpa pemberitahuan. File yang dihapus tidak bisa dikembalikan.'],
  ['Tanpa jaminan', 'Layanan gratis ini bisa mati, lambat, atau kehilangan data sewaktu-waktu. Simpan cadangan file Anda sendiri.'],
  ['Data', 'Admin dapat melihat file dan log server untuk menjaga keamanan. Jangan simpan data pribadi atau rahasia penting di sini.'],
];

export default function TermsPage() {
  return (
    <main className="max-w-xl mx-auto p-5 space-y-4">
      <h1 className="text-lg font-bold">Ketentuan Layanan Nexray</h1>
      {pasal.map(([judul, isi]) => (
        <section key={judul}>
          <h2 className="text-sm font-semibold">{judul}</h2>
          <p className="text-xs text-zinc-500 mt-1">{isi}</p>
        </section>
      ))}
      <Link href="/lapor" className="text-xs underline block">Laporkan penyalahgunaan</Link>
      <Link href="/register" className="text-xs underline">Kembali ke pendaftaran</Link>
    </main>
  );
}
