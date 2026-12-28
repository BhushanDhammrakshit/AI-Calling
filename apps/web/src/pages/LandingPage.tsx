import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BarChart3,
  CalendarCheck,
  Check,
  Code2,
  ChevronDown,
  CircleUserRound,
  Languages,
  MessageCircleMore,
  Network,
  PhoneCall,
  Play,
  ShieldCheck,
  Sparkles,
  UserRoundCheck,
  Volume2,
  Workflow,
  X,
} from 'lucide-react';
import BrandLogo from '../components/BrandLogo';

const features = [
  {
    icon: Languages,
    title: 'Natural multilingual conversations',
    description: 'Speak naturally across 8 Indian languages with real-time, context-aware responses.',
    className: 'md:col-span-2 md:row-span-2',
    visual: 'languages',
  },
  {
    icon: CalendarCheck,
    title: 'Automatic outcome capture',
    description: 'Promises, disputes, callback requests, and payment dates are logged automatically.',
    className: 'md:col-span-1',
  },
  {
    icon: ShieldCheck,
    title: 'Compliance & opt-out handling',
    description: 'Consent, do-not-call requests, and respectful call behavior stay in the workflow.',
    className: 'md:col-span-1',
  },
  {
    icon: Network,
    title: 'CRM & workspace integration',
    description: 'Connect customer records, campaigns, and next actions in one organized workspace.',
    className: 'md:col-span-1',
  },
  {
    icon: BarChart3,
    title: 'Real-time call analytics',
    description: 'See completion, intent, commitments, and follow-up trends as calls happen.',
    className: 'md:col-span-2',
    visual: 'analytics',
  },
  {
    icon: UserRoundCheck,
    title: 'Human escalation',
    description: 'Escalate sensitive moments or callback requests to a teammate without losing context.',
    className: 'md:col-span-1',
  },
];

const howItWorks = [
  { step: '01', title: 'Call placed', text: 'Launch a consent-based campaign.', icon: PhoneCall },
  { step: '02', title: 'AI greets & reminds', text: 'Introduce the reason with clarity.', icon: MessageCircleMore },
  { step: '03', title: 'AI listens & negotiates', text: 'Understand intent and offer a date.', icon: Sparkles },
  { step: '04', title: 'Outcome logged', text: 'Sync the next step automatically.', icon: Workflow },
];

const conversation = [
  { speaker: 'PromiseLine AI', text: 'Hello, this is PromiseLine calling on behalf of your business. Is now a good time to discuss your pending payment?', type: 'ai' },
  { speaker: 'Customer', text: 'Yes, I can speak for a minute.', type: 'customer' },
  { speaker: 'PromiseLine AI', text: 'Thank you. Would you like to review the amount or discuss a payment date?', type: 'ai' },
  { speaker: 'Customer', text: 'I can pay, but I need to wait until my salary comes in.', type: 'customer' },
  { speaker: 'PromiseLine AI', text: 'That is understandable. Would next Friday afternoon work for you?', type: 'ai' },
  { speaker: 'Customer', text: 'Next Friday is fine. I should be able to pay by the afternoon.', type: 'customer' },
];

const trustPoints = [
  { icon: ShieldCheck, title: 'Consent-based calling', text: 'Clear purpose and consent expectations are built into every campaign.' },
  { icon: UserRoundCheck, title: 'Opt-out automation', text: 'Do-not-call requests are captured and respected immediately.' },
  { icon: CircleUserRound, title: 'Privacy-minded', text: 'Customer data stays organized within your workspace and access controls.' },
  { icon: Sparkles, title: 'Non-aggressive tone', text: 'Calm, clear, and respectful—not a pressure-heavy collections bot.' },
];

const faqs = [
  {
    question: 'Is PromiseLine legal and compliant?',
    answer: 'PromiseLine supports consent-based calling, clear identification, and automatic opt-out handling. Local regulations differ, so teams should configure campaigns according to applicable rules and consult qualified legal counsel.',
  },
  {
    question: 'How natural does the voice sound?',
    answer: 'The agent uses natural turn-taking, context-aware responses, and concise language. It is designed for a calm, human conversation rather than a scripted sales pitch.',
  },
  {
    question: 'What languages are supported?',
    answer: 'PromiseLine supports major Indian languages including Hindi, Marathi, Tamil, Telugu, Kannada, Bengali, Gujarati, and English. Availability can vary by voice configuration.',
  },
  {
    question: 'What happens if a customer gets upset or asks for a callback?',
    answer: 'The agent recognizes frustration, callback requests, and escalation cues. It remains calm, captures the requested time, and routes the outcome to your team.',
  },
  {
    question: 'Can it integrate with our CRM or loan system?',
    answer: 'Yes. PromiseLine is designed to connect customer records and call outcomes to existing CRM, loan-management, or business systems through API-based integrations.',
  },
];

function Waveform({ compact = false }: { compact?: boolean }) {
  const heights = compact
    ? [12, 18, 25, 15, 30, 22, 14, 26, 18, 12]
    : [16, 28, 42, 24, 58, 34, 72, 44, 64, 30, 48, 22, 36, 18];
  return (
    <div className={`waveform ${compact ? 'waveform--compact' : ''}`} aria-hidden="true">
      {heights.map((height, index) => (
        <span key={index} style={{ height, animationDelay: `${index * 70}ms` }} />
      ))}
    </div>
  );
}

export default function LandingPage() {
  const [scrolled, setScrolled] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const elements = document.querySelectorAll('[data-reveal]');
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.14 },
    );
    elements.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, []);

  return (
    <main className="landing-page min-h-screen overflow-hidden text-white">
      <div className="grain" aria-hidden="true" />
      <div className="mesh mesh--one" aria-hidden="true" />
      <div className="mesh mesh--two" aria-hidden="true" />

      <nav className={`site-nav ${scrolled ? 'site-nav--scrolled' : ''}`} aria-label="Main navigation">
        <div className="mx-auto flex h-20 max-w-7xl items-center justify-between px-5 lg:px-8">
          <Link to="/" aria-label="PromiseLine home"><BrandLogo inverse /></Link>
          <div className="hidden items-center gap-8 lg:flex">
            <a href="#product">Product</a>
            <a href="#developer-api">Calling API</a>
            <a href="#how-it-works">How it works</a>
            <a href="#pricing">Pricing</a>
            <a href="#faq">FAQ</a>
          </div>
          <div className="flex items-center gap-2 sm:gap-3">
            <Link className="nav-link" to="/login">Sign in</Link>
            <Link className="gradient-button gradient-button--small" to="/register">Start free <ArrowRight size={15} /></Link>
          </div>
        </div>
      </nav>

      <section className="hero relative mx-auto grid max-w-7xl gap-14 px-5 pb-24 pt-28 lg:grid-cols-[1.05fr_.95fr] lg:items-center lg:px-8 lg:pb-32 lg:pt-36">
        <div className="relative z-10" data-reveal>
          <div className="eyebrow-pill"><Sparkles size={14} /> Now supporting 8 Indian languages</div>
          <h1 className="mt-7 max-w-4xl text-5xl font-semibold leading-[1.02] tracking-[-0.055em] sm:text-6xl lg:text-[5.25rem]">
            Every payment reminder deserves a <span className="gradient-text">human conversation.</span>
          </h1>
          <p className="mt-7 max-w-2xl text-lg leading-8 text-zinc-400 sm:text-xl">
            PromiseLine is an AI voice agent that makes respectful outbound payment calls, understands customer intent, and captures the next step automatically.
          </p>
          <div className="mt-9 flex flex-wrap gap-3">
            <Link className="gradient-button" to="/register">Create your workspace <ArrowRight size={18} /></Link>
            <Link className="ghost-button" to="/login">Sign in to PromiseLine</Link>
          </div>
          <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-3 text-xs text-zinc-500">
            <span className="flex items-center gap-2"><Check size={14} className="text-violet-400" /> No credit card</span>
            <span className="flex items-center gap-2"><Check size={14} className="text-violet-400" /> 14-day free trial</span>
            <span className="flex items-center gap-2"><Check size={14} className="text-violet-400" /> Live in minutes</span>
          </div>
        </div>

        <div className="hero-demo relative z-10" data-reveal>
          <div className="orbit-card orbit-card--top">
            <span className="orbit-icon"><BarChart3 size={14} /></span>
            <div><strong>98%</strong><small>call completion</small></div>
          </div>
          <div className="orbit-card orbit-card--bottom">
            <span className="orbit-icon"><Languages size={14} /></span>
            <div><strong>8 languages</strong><small>native voice</small></div>
          </div>
          <div className="call-panel">
            <div className="call-panel__top">
              <div>
                <p>LIVE AI CALL</p>
                <span><i /> Connected · 01:42</span>
              </div>
              <span className="call-id">PL–2849</span>
            </div>
            <div className="call-orb">
              <div className="call-orb__ring call-orb__ring--one" />
              <div className="call-orb__ring call-orb__ring--two" />
              <Waveform />
            </div>
            <div className="call-transcript">
              <div className="bubble bubble--ai">
                <span>PromiseLine AI</span>
                <p>Hello! I’m calling about your pending payment. Is now a good time?</p>
              </div>
              <div className="bubble bubble--customer">
                <span>Customer</span>
                <p>Yes, I can speak for a minute.</p>
              </div>
            </div>
            <div className="call-footer">
              <span><Volume2 size={14} /> Listening</span>
              <span>English · Female voice</span>
            </div>
          </div>
        </div>
      </section>

      <section className="trust-strip border-y border-white/[0.06]">
        <div className="mx-auto max-w-7xl px-5 py-7 lg:px-8">
          <p>Trusted by forward-thinking teams at</p>
          <div className="logo-row">
            <span>Northstar</span><span>HELIOS</span><span>Arcline</span><span>ORBITAL</span><span>Vertex Labs</span>
          </div>
        </div>
      </section>

      <section id="product" className="section-shell">
        <div className="section-heading" data-reveal>
          <div>
            <p className="section-kicker">One intelligent voice layer</p>
            <h2>Everything a payment conversation needs.</h2>
          </div>
          <p>Built to handle the full call lifecycle—from first ring to a clean, structured outcome—with no complicated setup.</p>
        </div>
        <div className="bento-grid">
          {features.map((feature, index) => {
            const Icon = feature.icon;
            return (
              <article key={feature.title} className={`bento-card ${feature.className}`} data-reveal style={{ transitionDelay: `${index * 70}ms` }}>
                <div className="bento-icon"><Icon size={20} /></div>
                <div>
                  <h3>{feature.title}</h3>
                  <p>{feature.description}</p>
                </div>
                {feature.visual === 'languages' && (
                  <div className="language-visual">
                    {['EN', 'हि', 'मर', 'த', 'తె'].map((language, languageIndex) => (
                      <span key={language} style={{ animationDelay: `${languageIndex * 150}ms` }}>{language}</span>
                    ))}
                  </div>
                )}
                {feature.visual === 'analytics' && (
                  <div className="analytics-visual">
                    <div className="analytics-top"><span>Call completion</span><strong>98.4%</strong></div>
                    <div className="chart-bars">{[35, 52, 46, 70, 64, 82, 74, 94, 88, 100].map((bar, barIndex) => <i key={barIndex} style={{ height: `${bar}%` }} />)}</div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </section>

      <section id="developer-api" className="section-shell section-shell--border">
        <div className="developer-api-promo" data-reveal>
          <div className="developer-api-promo__copy">
            <span className="developer-api-promo__icon"><Code2 size={20} /></span>
            <p className="section-kicker">For developers</p>
            <h2>Make a call from your own product.</h2>
            <p>Upload a recording, create an API key, and submit phone numbers from your backend. Get per-number call status and duration back as JSON.</p>
            <div className="developer-api-promo__actions">
              <Link className="gradient-button" to="/api">Explore the calling API <ArrowRight size={17} /></Link>
              <Link className="ghost-button" to="/register?next=%2Fapi">Create an account</Link>
            </div>
            <span className="developer-api-promo__note"><ShieldCheck size={14} /> API access, usage metrics, and call logs in your workspace</span>
          </div>
          <div className="developer-api-promo__code">
            <div><i /><i /><i /><span>POST /api/v1/call-batches</span></div>
            <pre><code>{`{
  "audioId": "YOUR_AUDIO_ID",
  "phoneNumbers": ["+919876543210"],
  "consentConfirmed": true
}`}</code></pre>
            <footer><span>202 Accepted</span><span>{'{ batchId, statusUrl }'}</span></footer>
          </div>
        </div>
      </section>

      <section id="how-it-works" className="section-shell section-shell--border">
        <div className="section-heading section-heading--center" data-reveal>
          <div>
            <p className="section-kicker">How it works</p>
            <h2>From dial to decision in four steps.</h2>
          </div>
          <p>PromiseLine handles the conversation and turns the result into a clear next action.</p>
        </div>
        <div className="steps" data-reveal>
          {howItWorks.map((item, index) => {
            const Icon = item.icon;
            return (
              <div className="step" key={item.step}>
                <div className="step-node">
                  <span>{item.step}</span>
                  <Icon size={23} />
                </div>
                <h3>{item.title}</h3>
                <p>{item.text}</p>
                {index < howItWorks.length - 1 && <div className="step-line" aria-hidden="true"><i /></div>}
              </div>
            );
          })}
        </div>
      </section>

      <section id="conversation" className="section-shell">
        <div className="conversation-grid">
          <div className="conversation-copy" data-reveal>
            <p className="section-kicker">Hear how natural it sounds</p>
            <h2>A conversation customers don’t want to hang up on.</h2>
            <p>PromiseLine listens for context, understands constraints, and offers a realistic option—without pressure or robotic scripts.</p>
            <button className="ghost-button" type="button"><Play size={17} fill="currentColor" /> Listen to a sample call</button>
            <div className="outcome-card">
              <span><CalendarCheck size={18} /></span>
              <div><small>OUTCOME CAPTURED</small><strong>Payment promised · Next Friday</strong><p>Follow-up reminder requested</p></div>
            </div>
          </div>
          <div className="transcript-panel" data-reveal>
            <div className="transcript-header">
              <div><span className="status-dot" /><div><strong>Payment reminder call</strong><small>Sample transcript · 02:18</small></div></div>
              <span className="transcript-chip">OUTCOME CAPTURED</span>
            </div>
            <div className="transcript-body">
              {conversation.map((message, index) => (
                <div key={index} className={`transcript-row transcript-row--${message.type}`}>
                  <div className="transcript-avatar">{message.type === 'ai' ? <Sparkles size={14} /> : <CircleUserRound size={14} />}</div>
                  <div>
                    <small>{message.speaker}</small>
                    <p>{message.text}</p>
                  </div>
                </div>
              ))}
            </div>
            <div className="transcript-footer"><span><Volume2 size={14} /> AI voice active</span><span>English · 1.0x</span></div>
          </div>
        </div>
      </section>

      <section id="trust" className="section-shell section-shell--border">
        <div className="trust-heading" data-reveal>
          <p className="section-kicker">Trust, built in</p>
          <h2>Respectful by design.<br /><span className="gradient-text">Compliant by workflow.</span></h2>
          <p>Payment conversations need care. PromiseLine keeps the experience clear, calm, and aligned with consent and opt-out expectations.</p>
        </div>
        <div className="trust-grid">
          {trustPoints.map((item, index) => {
            const Icon = item.icon;
            return (
              <article key={item.title} data-reveal style={{ transitionDelay: `${index * 70}ms` }}>
                <span><Icon size={21} /></span>
                <h3>{item.title}</h3>
                <p>{item.text}</p>
              </article>
            );
          })}
        </div>
      </section>

      <section id="pricing" className="section-shell">
        <div className="cta-panel" data-reveal>
          <div className="cta-glow" aria-hidden="true" />
          <p className="section-kicker">Ready when you are</p>
          <h2>Ready to automate your reminder calls?</h2>
          <p>Start with a single campaign or bring your whole customer workflow. PromiseLine grows with your team.</p>
          <div>
            <Link className="gradient-button" to="/register">Book a demo <ArrowRight size={18} /></Link>
            <Link className="ghost-button" to="/register">Start free</Link>
          </div>
          <span className="cta-note"><Check size={14} /> No credit card required</span>
        </div>
      </section>

      <section id="faq" className="section-shell section-shell--border">
        <div className="faq-layout">
          <div className="faq-heading" data-reveal>
            <p className="section-kicker">FAQ</p>
            <h2>Questions,<br />answered.</h2>
            <p>Everything you need to understand how PromiseLine works in the real world.</p>
          </div>
          <div className="faq-list" data-reveal>
            {faqs.map((faq, index) => {
              const isOpen = openFaq === index;
              return (
                <div className={`faq-item ${isOpen ? 'faq-item--open' : ''}`} key={faq.question}>
                  <button type="button" onClick={() => setOpenFaq(isOpen ? null : index)} aria-expanded={isOpen}>
                    <span>{faq.question}</span><ChevronDown size={19} />
                  </button>
                  <div className="faq-answer"><p>{faq.answer}</p></div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <footer className="landing-footer">
        <div className="footer-grid">
          <div>
            <Link to="/" aria-label="PromiseLine home"><BrandLogo inverse /></Link>
            <p>Polite, multilingual AI voice calling that turns payment conversations into clear next steps.</p>
            <div className="social-links">
              <a href="https://www.linkedin.com" target="_blank" rel="noreferrer" aria-label="LinkedIn">
                <svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor" aria-hidden="true"><path d="M5.3 8.2H2.1V21h3.2V8.2ZM3.7 2a1.9 1.9 0 1 0 0 3.8 1.9 1.9 0 0 0 0-3.8ZM21.8 13.7c0-3.8-2-5.6-4.7-5.6-2.2 0-3.1 1.2-3.7 2V8.2h-3.2V21h3.2v-6.3c0-1.7.3-3.3 2.4-3.3 2.1 0 2.1 1.9 2.1 3.4V21h3.2l.7-7.3Z" /></svg>
              </a>
              <a href="https://x.com" target="_blank" rel="noreferrer" aria-label="X"><X size={17} /></a>
              <a href="https://github.com" target="_blank" rel="noreferrer" aria-label="GitHub">
                <svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 0 0-3.16 19.49c.5.09.68-.22.68-.48v-1.86c-2.78.61-3.37-1.18-3.37-1.18-.45-1.16-1.11-1.47-1.11-1.47-.91-.62.07-.61.07-.61 1 .07 1.53 1.03 1.53 1.03.89 1.53 2.34 1.09 2.91.83.09-.65.35-1.09.63-1.34-2.22-.25-4.56-1.11-4.56-4.94 0-1.09.39-1.98 1.03-2.68-.1-.25-.45-1.27.1-2.64 0 0 .84-.27 2.75 1.02A9.58 9.58 0 0 1 12 7.3c.85 0 1.71.11 2.51.34 1.91-1.29 2.75-1.02 2.75-1.02.55 1.37.2 2.39.1 2.64.64.7 1.03 1.59 1.03 2.68 0 3.84-2.34 4.68-4.57 4.93.36.31.68.92.68 1.86v2.76c0 .27.18.58.69.48A10 10 0 0 0 12 2Z" /></svg>
              </a>
            </div>
          </div>
          <div><h3>Product</h3><a href="#product">Features</a><a href="#how-it-works">How it works</a><a href="#pricing">Pricing</a></div>
          <div><h3>Company</h3><a href="#conversation">Sample call</a><a href="#trust">About</a><a href="#faq">Support</a></div>
          <div><h3>Legal</h3><a href="#trust">Privacy</a><a href="#trust">Terms</a><a href="#trust">Responsible use</a></div>
          <div><h3>Resources</h3><a href="#developer-api">Calling API</a><a href="#conversation">Call examples</a><a href="#trust">Compliance</a></div>
        </div>
        <div className="footer-bottom"><span>© 2026 PromiseLine. All rights reserved.</span><span>Built for respectful conversations.</span></div>
      </footer>
    </main>
  );
}
