import { PhoneCall } from 'lucide-react';
import { Link } from 'react-router-dom';
import SamplePlayer from '../components/SamplePlayer';
import BrandLogo from '../components/BrandLogo';
import './landing.css';

const conversation = [
  { speaker: 'PromiseLine AI', text: 'Hello, this is PromiseLine calling on behalf of your business. Is now a good time to discuss your pending payment&copy;', type: 'ai' },
  { speaker: 'Customer', text: 'Yes, I can speak for a minute.', type: 'customer' },
  { speaker: 'PromiseLine AI', text: 'Thank you. Would you like to review the amount or discuss a payment date?', type: 'ai' },
  { speaker: 'Customer', text: 'I can pay, but I need to wait until my salary comes in.', type: 'customer' },
  { speaker: 'PromiseLine AI', text: 'That is understandable. Would next Friday afternoon work for you?', type: 'ai' },
  { speaker: 'Customer', text: 'Next Friday is fine. I should be able to pay by the afternoon.', type: 'customer' },
];

const faqs = [
  { question: 'Where can I check consent?', answer: 'Open Compliance to review customer consent and opt-out records before starting a campaign.' },
  {
    question: 'What languages are supported?',
    answer: 'PromiseLine supports major Indian languages including Hindi, Marathi, Tamil, Telugu, Kannada, Bengali, Gujarati, and English. Availability can vary by voice configuration.',
  },
  {
    question: 'How do I check calls sent through the API?',
    answer: 'Use the status URL returned when you submit a batch to check each number and call duration.',
  },
];


function CallPreview() {
  return (
    <div className="call-art" aria-hidden="true">
      <svg viewBox="0 -50 1000 350" preserveAspectRatio="none">
        {Array.from({ length: 36 }, (_, i) => (
          <path key={i} fill="none" stroke={i < 18 ? '#0071e3' : '#00a6d6'} strokeOpacity=".36"
            d={`M0 130 C150 ${130-i*3} 210 ${-85+i*12} 340 125 S680 ${275-i*10} 750 125 S920 ${90+i*4} 1000 125`} />
        ))}
      </svg>
      <div className="call-device">
        <PhoneCall size={25} />
        <strong>Payment reminder</strong>
        <small>Sample call</small>
        <p>{conversation[4].text}</p>
        <p>{conversation[5].text}</p>
      </div>
    </div>
  );
}

export default function LandingPage() {
  return (
    <main className="promise-home">
      <nav aria-label="Main navigation">
        <div>
          <Link to="/" aria-label="PromiseLine home"><BrandLogo /></Link>
          <a href="#conversation">Sample call</a>
          <a href="#developer-api">Calling API</a>
          <a href="#faq">FAQ</a>
          <Link to="/login">Sign in</Link>
        </div>
      </nav>

      <section className="promise-hero">
        <h1>Payment reminders.</h1>
        <p>AI calls in your customer’s language.</p>
        <div className="promise-actions">
          <Link className="promise-primary" to="/register">Get started</Link>
          <a href="#conversation">Hear a sample</a>
        </div>
        <CallPreview />
      </section>

      <section id="conversation">
        <h2>Listen to a sample call</h2>
        <p>Hear how PromiseLine agrees on a payment date and time.</p>
        <SamplePlayer lines={conversation} />
        <details>
          <summary>Read the sample transcript</summary>
          {conversation.map(line => (
            <p key={line.text}><strong>{line.speaker}</strong> {line.text}</p>
          ))}
        </details>
      </section>

      <section id="developer-api">
        <h2>Calling API</h2>
        <p>Send recorded calls from your app and check the result for each number.</p>
        <div className="promise-actions">
          <Link className="promise-primary" to="/api">Explore the API</Link>
          <Link to="/register?next=%2Fapi">Create an account</Link>
        </div>
        <figure>
          <figcaption>POST /api/v1/call-batches</figcaption>
          <pre><code>{`{
  "audioId": "YOUR_AUDIO_ID",
  "phoneNumbers": ["+919876543210"],
  "consentConfirmed": true
}`}</code></pre>
          <figcaption>202 Accepted &middot; {'{ batchId, statusUrl }'}</figcaption>
        </figure>
      </section>

      <section id="faq">
        <h2>Frequently asked questions</h2>
        {faqs.map(({ question, answer }) => (
          <details key={question}>
            <summary>{question}</summary>
            <p>{answer}</p>
          </details>
        ))}
      </section>

      <footer>
        <span>&copy; 2026 PromiseLine</span>
        <Link to="/login">Sign in</Link>
        <Link to="/register">Register</Link>
        {[
          ['LinkedIn', import.meta.env.VITE_LINKEDIN_URL],
          ['X', import.meta.env.VITE_X_URL],
          ['GitHub', import.meta.env.VITE_GITHUB_URL],
        ].map(([name, url]) => url && <a key={name} href={url} target="_blank" rel="noreferrer">{name}</a>)}
        {import.meta.env.VITE_PRIVACY_URL && <a href={import.meta.env.VITE_PRIVACY_URL}>Privacy</a>}
        {import.meta.env.VITE_TERMS_URL && <a href={import.meta.env.VITE_TERMS_URL}>Terms</a>}
      </footer>
    </main>
  );
}
