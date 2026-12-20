export type AssistantLink = { label: string; href: string };
export type AssistantReply = { text: string; link?: AssistantLink };
export type QuickQuestion = { id: string; question: string };

type Topic = {
  id: string;
  keywords: string[];
  tr: AssistantReply;
  en: AssistantReply;
};

const foldMap: Record<string, string> = {
  ç: "c",
  ğ: "g",
  ı: "i",
  ö: "o",
  ş: "s",
  ü: "u",
};

function normalize(input: string): string {
  return input
    .toLocaleLowerCase("tr")
    .replace(/[çğıöşü]/g, (c) => foldMap[c] ?? c)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const topics: Topic[] = [
  {
    id: "deploy",
    keywords: ["yayin", "yayinla", "deploy", "github", "repo", "branch", "kesinti", "downtime", "baslat", "durdur"],
    tr: {
      text: "Projeler sayfasından yeni bir proje ve uygulama ekleyip GitHub repo adresini yaz. Yayınla düğmesine bastığında Surn kodu çeker, derler, sağlık kontrolünden (500 altı yanıt) geçirir ve eski sürümü kapatmadan trafiği yeni sürüme aktarır.",
      link: { label: "Projelere git", href: "/projects" },
    },
    en: {
      text: "Create a project and add an app with your GitHub repository URL. Clicking Deploy builds the image, waits for a healthy response (HTTP < 500), and switches traffic without downtime.",
      link: { label: "Go to Projects", href: "/projects" },
    },
  },
  {
    id: "dockerfile",
    keywords: ["dockerfile", "nextjs", "next", "node", "nodejs", "npm", "pnpm", "yarn", "bun", "go", "statik", "static", "otomatik", "derle", "build"],
    tr: {
      text: "Evet. Repoda Dockerfile yoksa Surn; Next.js, Node.js (npm, pnpm, yarn, bun), Go ve statik HTML projelerini otomatik algılayıp uygun derleme planını kendisi oluşturur.",
      link: { label: "Projelere git", href: "/projects" },
    },
    en: {
      text: "Yes. When no Dockerfile is found, Surn automatically detects Next.js, Node.js (npm, pnpm, yarn, bun), Go, and static HTML repositories and generates a build plan.",
      link: { label: "Go to Projects", href: "/projects" },
    },
  },
  {
    id: "domain",
    keywords: ["domain", "alan", "ssl", "https", "http", "caddy", "dns", "sslip", "nip", "traefik", "yonlendir", "redirect", "noindex"],
    tr: {
      text: "Uygulamanın Domain sekmesinden birden fazla alan adı, özel port, 301/302 yönlendirme ve noindex ayarı tanımlayabilirsin. Caddy gerçek domainler için otomatik HTTPS sertifikası alır; yerel denemeler için .localhost, sslip.io, nip.io veya traefik.me üreteci hazırdır.",
      link: { label: "Projelere git", href: "/projects" },
    },
    en: {
      text: "In an app's Domain section you can manage multiple domains, custom ports, 301/302 redirects, noindex, and DNS checks. Caddy provisions HTTPS automatically; local tests can generate .localhost, sslip.io, nip.io, or traefik.me addresses.",
      link: { label: "Go to Projects", href: "/projects" },
    },
  },
  {
    id: "env",
    keywords: ["ortam", "degisken", "env", "dotenv", "secret", "buildkit", "mask", "gizle", "gelistirici", "developer", "buildtime", "runtime"],
    tr: {
      text: "Ortam değişkenleri AES-256-GCM ile şifrelenir ve varsayılan olarak derleme/çalışma loglarında maskelenir. Normal görünümde sıralama, buildtime/runtime ayrımı, BuildKit secret ve filtreleme; Geliştirici görünümünde ise toplu .env editörü vardır.",
      link: { label: "Projelere git", href: "/projects" },
    },
    en: {
      text: "Environment variables are encrypted with AES-256-GCM and masked in build/runtime logs by default. Use Normal view for ordering, buildtime/runtime flags, BuildKit secrets, and filtering, or switch to Developer view for bulk .env editing.",
      link: { label: "Go to Projects", href: "/projects" },
    },
  },
  {
    id: "monitoring",
    keywords: ["izle", "izleme", "kaynak", "cpu", "ram", "bellek", "disk", "ag", "network", "log", "loglar", "hata", "monitor", "grafik"],
    tr: {
      text: "İzleme > Kaynaklar ekranından CPU, RAM, disk, ağ geçmişi ve konteyner tüketimlerini; İzleme > Loglar ekranından ise uygulama, derleme, proxy ve sistem loglarını filtreleyerek canlı takip edebilirsin.",
      link: { label: "Kaynakları aç", href: "/monitoring/resources" },
    },
    en: {
      text: "Use Monitoring > Resources for live CPU, RAM, disk, network, and container metrics, and Monitoring > Logs to filter application, build, proxy, and system logs.",
      link: { label: "Open Resources", href: "/monitoring/resources" },
    },
  },
  {
    id: "terminal",
    keywords: ["terminal", "shell", "ssh", "konsol", "komut", "container", "konteyner", "xterm"],
    tr: {
      text: "Terminal sayfasından şifre doğrulamasıyla doğrudan localhost veya çalışan Docker konteynerlerine etkileşimli kabuk açabilirsin. Oturumlar yalnızca yerel panelden, aktif oturum ve origin kontrolüyle kabul edilir.",
      link: { label: "Terminali aç", href: "/terminal" },
    },
    en: {
      text: "Open an interactive shell on localhost or any running Docker container from the Terminal page after password confirmation. Connections require a valid session, loopback origin, and rate-limited password check.",
      link: { label: "Open Terminal", href: "/terminal" },
    },
  },
  {
    id: "notifications",
    keywords: ["bildirim", "mail", "eposta", "email", "smtp", "resend", "brevo", "discord", "telegram", "slack", "webhook", "uyari"],
    tr: {
      text: "Bildirimler menüsünden E-posta (SMTP, Resend, Brevo), Discord, Telegram, Slack ve Webhook kanallarını yapılandırabilirsin. Anahtarlar şifreli saklanır; olay seçimi, test gönderimi ve gönderim geçmişi mevcuttur.",
      link: { label: "Bildirimlere git", href: "/notifications/email" },
    },
    en: {
      text: "Configure Email (SMTP, Resend, Brevo), Discord, Telegram, Slack, and Webhook channels under Notifications. Secrets are stored encrypted with event selection, test sends, and delivery history.",
      link: { label: "Go to Notifications", href: "/notifications/email" },
    },
  },
  {
    id: "security",
    keywords: ["guvenlik", "2fa", "totp", "sifre", "parola", "sil", "silme", "proje sil", "reset", "kurtarma", "recovery", "kod"],
    tr: {
      text: "Güvenlik ayarlarından TOTP 2FA açabilir ve 10 tek kullanımlık kurtarma kodu alabilirsin. Proje silme işlemi proje adını birebir yazıp admin şifreni girmeni gerektirir. Şifre veya 2FA kaybında sunucuda `surn reset-password` veya `surn disable-2fa` çalıştırabilirsin.",
      link: { label: "Güvenlik ayarları", href: "/settings/security" },
    },
    en: {
      text: "Enable TOTP 2FA and get 10 recovery codes in Security settings. Deleting a project requires typing its exact name and confirming your password. On the server CLI you can recover with `surn reset-password` or `surn disable-2fa`.",
      link: { label: "Security settings", href: "/settings/security" },
    },
  },
  {
    id: "greeting",
    keywords: ["merhaba", "selam", "slm", "hi", "hello", "hey", "yardim", "help", "naber", "gunaydin"],
    tr: {
      text: "Merhaba! Ben Surn AI. Uygulama yayınlama, Dockerfile'sız otomatik derleme, domain/HTTPS, şifreli ortam değişkenleri, izleme, terminal, bildirimler ve güvenlik hakkında hızlı cevaplar verebilirim.",
    },
    en: {
      text: "Hi! I am Surn AI. I can give quick answers about deployments, Dockerfile-less builds, domains/HTTPS, encrypted environment variables, monitoring, terminal, notifications, and security.",
    },
  },
];

export function quickQuestions(language: string): QuickQuestion[] {
  if (language === "tr") {
    return [
      { id: "deploy", question: "Nasıl uygulama yayınlarım?" },
      { id: "dockerfile", question: "Dockerfile olmadan yayınlanabilir mi?" },
      { id: "domain", question: "Domain ve HTTPS nasıl eklenir?" },
      { id: "env", question: "Ortam değişkenleri güvenli mi?" },
      { id: "notifications", question: "Bildirimleri nasıl açarım?" },
      { id: "security", question: "Proje silme ve 2FA güvenliği" },
    ];
  }
  return [
    { id: "deploy", question: "How do I deploy an app?" },
    { id: "dockerfile", question: "Can I deploy without a Dockerfile?" },
    { id: "domain", question: "How do domains and HTTPS work?" },
    { id: "env", question: "Are environment variables encrypted?" },
    { id: "notifications", question: "How do I enable notifications?" },
    { id: "security", question: "Project deletion and 2FA security" },
  ];
}

export function answerQuestion(input: string, language: string): AssistantReply {
  const q = normalize(input);
  const tr = language === "tr";
  if (!q) {
    return tr
      ? { text: "Bir soru yazabilir veya yukarıdaki hazır başlıklardan birini seçebilirsin." }
      : { text: "Type a question or pick one of the quick options above." };
  }

  let best: Topic | null = null;
  let bestScore = 0;
  const words = q.split(" ");

  for (const topic of topics) {
    let score = 0;
    for (const kw of topic.keywords) {
      if (q === kw) score += 5;
      else if (kw.includes(" ") && q.includes(kw)) score += 4;
      else if (words.includes(kw)) score += 4;
      else if (kw.length >= 3 && words.some((w) => w.startsWith(kw))) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      best = topic;
    }
  }

  if (best && bestScore > 0) {
    return tr ? best.tr : best.en;
  }

  return tr
    ? {
        text: "Bu konuda hazır bir cevabım yok. Yayınlama, Dockerfile algılama, domain/HTTPS, ortam değişkenleri, izleme/loglar, terminal, bildirimler veya güvenlik hakkında sorabilirsin.",
      }
    : {
        text: "I do not have a built-in answer for that yet. Try asking about deployments, Dockerfile detection, domains/HTTPS, environment variables, monitoring/logs, terminal, notifications, or security.",
      };
}
