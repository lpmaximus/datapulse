import { requirePlatformAdmin } from "@/lib/authz";
import { PasswordForm } from "@/components/password-form";
import { PageHeader } from "@/components/admin/admin-ui";
import { Card } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function AdminPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ required?: string }>;
}) {
  const { required } = await searchParams;
  const admin = await requirePlatformAdmin({ allowPasswordChange: true });

  return (
    <div className="max-w-2xl space-y-6">
      <PageHeader title="Minha senha" description={admin.email} />
      {required || admin.mustChangePassword ? (
        <p className="rounded-md border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-800">
          Sua senha é provisória. Defina uma senha própria para usar a administração.
        </p>
      ) : null}
      <Card>
        <PasswordForm />
      </Card>
    </div>
  );
}
