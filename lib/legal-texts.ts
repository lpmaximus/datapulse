/**
 * Textos PROVISÓRIOS dos Termos de Uso e da Política de Privacidade.
 *
 * Rascunho técnico para o beta, escrito a partir do que o sistema faz hoje.
 * NÃO é texto revisado por advogado. Itens entre colchetes ([A DEFINIR]) são
 * lacunas a preencher na revisão jurídica. Ao trocar por texto definitivo,
 * atualize LEGAL_VERSION e LEGAL_IS_DRAFT em lib/legal.ts.
 */

export interface LegalSection {
  title: string;
  paragraphs: string[];
}

export const TERMS_TITLE = "Termos de Uso";
export const PRIVACY_TITLE = "Política de Privacidade";

export const TERMS: LegalSection[] = [
  {
    title: "1. Quem oferece o serviço",
    paragraphs: [
      "O DataPulse é oferecido pela L2tech ([A DEFINIR: razão social e CNPJ]), com sede em Belo Horizonte, MG.",
      "Ao usar o DataPulse você concorda com estes Termos e declara ter lido a Política de Privacidade.",
    ],
  },
  {
    title: "2. O que é o DataPulse",
    paragraphs: [
      "O DataPulse é uma plataforma para controle de projetos de engenharia: tarefas, documentos, revisões, horas, medições e indicadores.",
      "O serviço está em fase beta. Funcionalidades podem mudar, ser suspensas ou apresentar falhas. Avisaremos com antecedência mudanças que afetem o seu trabalho, sempre que possível.",
    ],
  },
  {
    title: "3. Conta e acesso",
    paragraphs: [
      "O acesso é por convite do administrador do workspace. Cada conta é pessoal e intransferível.",
      "Você é responsável por manter sua senha em sigilo e por avisar o administrador do seu workspace se suspeitar de uso indevido.",
      "O administrador do workspace decide quem tem acesso e com qual papel, e pode desativar contas.",
    ],
  },
  {
    title: "4. Seus dados e arquivos",
    paragraphs: [
      "As informações e arquivos que você e sua organização inserem no DataPulse continuam pertencendo à sua organização. A L2tech os usa apenas para prestar o serviço.",
      "Os dados de cada workspace ficam separados dos demais. Nenhum outro cliente tem acesso a eles.",
      "Cada workspace tem um limite de armazenamento de arquivos, informado na tela de Arquivos.",
    ],
  },
  {
    title: "5. Responsabilidade técnica",
    paragraphs: [
      "O DataPulse é uma ferramenta de apoio à gestão e à verificação. Ele não aprova projetos, não emite parecer técnico e não substitui a responsabilidade do profissional habilitado nem a Anotação de Responsabilidade Técnica (ART).",
      "Indicadores, alertas e apontamentos gerados pelo sistema, inclusive por recursos automáticos ou de inteligência artificial, são sugestões que precisam de conferência humana.",
    ],
  },
  {
    title: "6. Uso aceitável",
    paragraphs: [
      "Não é permitido usar o DataPulse para armazenar conteúdo ilegal, tentar acessar dados de outros workspaces, contornar limites técnicos ou prejudicar o funcionamento do serviço.",
      "Em caso de violação, a L2tech pode suspender o acesso, comunicando o administrador do workspace.",
    ],
  },
  {
    title: "7. Disponibilidade",
    paragraphs: [
      "Durante o beta o serviço é oferecido sem garantia de disponibilidade contínua. O banco de dados tem cópias de segurança.",
      "[A DEFINIR: limitação de responsabilidade e condições comerciais, quando houver cobrança.]",
    ],
  },
  {
    title: "8. Encerramento",
    paragraphs: [
      "A organização pode pedir o encerramento do workspace a qualquer momento. Antes da exclusão, os dados podem ser exportados mediante solicitação.",
      "[A DEFINIR: prazo de guarda após o encerramento.]",
    ],
  },
  {
    title: "9. Alterações destes Termos",
    paragraphs: [
      "Quando estes Termos ou a Política de Privacidade mudarem de forma relevante, você verá a nova versão e precisará aceitá-la antes de continuar usando o sistema.",
    ],
  },
  {
    title: "10. Contato e foro",
    paragraphs: [
      "Dúvidas sobre estes Termos: [A DEFINIR: e-mail de contato].",
      "[A DEFINIR: legislação aplicável e foro.]",
    ],
  },
];

export const PRIVACY: LegalSection[] = [
  {
    title: "1. Quem trata os seus dados",
    paragraphs: [
      "A L2tech ([A DEFINIR: razão social e CNPJ]) opera o DataPulse. Para os dados de projeto inseridos pelas organizações, a L2tech atua como operadora, seguindo as instruções da organização (controladora). Para os dados de cadastro e de segurança da sua conta, a L2tech é controladora.",
    ],
  },
  {
    title: "2. Quais dados coletamos",
    paragraphs: [
      "Cadastro: nome, e-mail, papel, cargo e empresa, informados pelo administrador do workspace ou por você.",
      "Segurança e uso: data e hora de acesso, endereço IP, tentativas de login, sessões abertas e registro de ações administrativas (auditoria).",
      "Conteúdo de trabalho: projetos, tarefas, documentos, revisões, horas, medições, comentários e arquivos inseridos no sistema.",
      "Não usamos cookies de publicidade. Usamos apenas o cookie de sessão necessário para manter você conectado.",
    ],
  },
  {
    title: "3. Para que usamos",
    paragraphs: [
      "Para prestar o serviço contratado pela sua organização (execução de contrato).",
      "Para proteger as contas e o sistema contra acessos indevidos, como o bloqueio temporário após tentativas de login com erro (legítimo interesse).",
      "Para corrigir falhas técnicas. Os relatórios de erro são enviados sem dados pessoais.",
    ],
  },
  {
    title: "4. Com quem compartilhamos",
    paragraphs: [
      "Com fornecedores de infraestrutura que operam o serviço em nosso nome: Vercel (hospedagem e armazenamento de arquivos), Neon (banco de dados) e Sentry (relatórios de erro, sem dados pessoais). Se a sua organização ligar a integração com o Autodesk Construction Cloud, dados de projeto são trocados com a Autodesk.",
      "Esses fornecedores podem armazenar dados fora do Brasil. [A DEFINIR: regiões e salvaguardas da transferência internacional.]",
      "Não vendemos dados pessoais.",
    ],
  },
  {
    title: "5. Por quanto tempo guardamos",
    paragraphs: [
      "Tentativas de login e sessões expiradas são apagadas depois de 90 dias.",
      "Dados de cadastro e de trabalho ficam guardados enquanto o workspace estiver ativo. [A DEFINIR: prazo após o encerramento.]",
      "O registro de aceite destes documentos e a auditoria administrativa são guardados como prova, mesmo após a desativação da conta.",
    ],
  },
  {
    title: "6. Seus direitos",
    paragraphs: [
      "Você pode pedir confirmação, acesso, correção, anonimização, portabilidade ou exclusão dos seus dados pessoais, nos termos da Lei Geral de Proteção de Dados (Lei 13.709/2018).",
      "Pedidos sobre dados de projeto devem ser feitos ao administrador da sua organização. Pedidos sobre a sua conta podem ser feitos a nós: [A DEFINIR: e-mail do encarregado].",
    ],
  },
  {
    title: "7. Segurança",
    paragraphs: [
      "Senhas são guardadas com criptografia de mão única. O tráfego é cifrado (HTTPS). Os dados de cada workspace são isolados e o acesso a arquivos é verificado a cada download.",
    ],
  },
  {
    title: "8. Alterações desta Política",
    paragraphs: [
      "Mudanças relevantes nesta Política serão apresentadas para novo aceite antes de você continuar usando o sistema.",
    ],
  },
];
