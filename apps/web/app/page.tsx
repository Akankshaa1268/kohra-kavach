import Link from 'next/link';

// Placeholder. The full V0-refined landing page replaces this on Day 2.
export default function Home() {
  return (
    <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24, textAlign: 'center' }}>
      <div>
        <p className="kicker" style={{ color: 'var(--caution)' }}>Fog crash shield for Indian highways</p>
        <h1 style={{ margin: '12px 0 0', fontSize: 'clamp(56px, 10vw, 140px)', lineHeight: .9, letterSpacing: '-.045em' }}>
          Kohra <span className="serif" style={{ color: 'var(--peach)' }}>Kavach</span>
        </h1>
        <p style={{ fontSize: 22, color: 'var(--mute)' }}>Fog hides the road. Not the danger.</p>
        <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap', marginTop: 28 }}>
          <Link className="btn btn-primary" href="/drive/">Start driving</Link>
          <Link className="btn" href="/control/">Control room</Link>
        </div>
      </div>
    </main>
  );
}
