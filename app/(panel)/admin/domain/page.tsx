import DomainPanel from '@/components/domain-panel';

export default function AdminDomainPage() {
  return (
    <div className="max-w-3xl pb-12">
      <h1 className="text-lg font-bold mb-4">Kelola Domain</h1>
      <DomainPanel serverId="panel" manage />
    </div>
  );
}
