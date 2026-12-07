/**
 * Cria o administrador da plataforma — usuário ÚNICO que gerencia contas e faz
 * a manutenção do sistema em /admin. Ele não pertence a nenhum workspace, não
 * vê projetos e não cria workspaces (o banco garante: CHECK + triggers).
 *
 * Uso:
 *   npx tsx scripts/create-platform-admin.ts "Nome" email@exemplo.com
 *
 * Use um e-mail exclusivo para essa conta (ex.: admin@l2techs.com), não o seu
 * de trabalho nos projetos. Recusa se já existir um administrador da plataforma.
 * Esqueceu a senha? `npx tsx scripts/reset-admin-password.ts email`.
 */
import { prisma } from "../lib/prisma";
import { generateTemporaryPassword, hashPassword } from "../lib/password";

async function main() {
  const [nameRaw, emailRaw] = process.argv.slice(2);
  if (!nameRaw || !emailRaw) {
    console.error('Uso: npx tsx scripts/create-platform-admin.ts "Nome" email@exemplo.com');
    process.exit(1);
  }
  const name = nameRaw.trim();
  const email = emailRaw.trim().toLowerCase();

  const current = await prisma.user.findFirst({
    where: { isPlatformAdmin: true },
    select: { email: true },
  });
  if (current) {
    console.error(`Já existe um administrador da plataforma: ${current.email}. Só pode haver um.`);
    process.exit(1);
  }

  if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) {
    console.error(
      `O e-mail "${email}" já tem cadastro. Use um e-mail exclusivo para o administrador da plataforma.`,
    );
    process.exit(1);
  }

  const temporaryPassword = generateTemporaryPassword();
  const admin = await prisma.user.create({
    data: {
      name,
      email,
      organizationId: null,
      isPlatformAdmin: true,
      passwordHash: await hashPassword(temporaryPassword),
      mustChangePassword: true,
    },
    select: { id: true },
  });

  await prisma.auditLog.create({
    data: {
      actorId: admin.id,
      actorEmail: email,
      action: "platform-admin.create",
      summary: `Administrador da plataforma criado por script: ${email}.`,
      targetType: "user",
      targetId: admin.id,
    },
  });

  console.log(`Administrador da plataforma criado: ${name} <${email}>`);
  console.log(`Senha provisória: ${temporaryPassword}`);
  console.log("Troca obrigatória no primeiro login. Depois de entrar, ele cai direto em /admin.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
