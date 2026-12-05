import React from 'react';
import { Link } from 'react-router-dom';
import { TopBar } from '../components/TopBar';

interface LegalPageProps {
  kind: 'terms' | 'privacy' | 'refunds' | 'shipping' | 'contact';
}

const CONTENT: Record<
  LegalPageProps['kind'],
  { title: string; updated: string; sections: Array<{ heading: string; body: string[] }> }
> = {
  terms: {
    title: 'Terms of Sale & Marketplace Agreement',
    updated: 'Updated December 2026',
    sections: [
      {
        heading: '1. Marketplace & Merchant of Record',
        body: [
          'Folio Room Press Pvt Ltd (Mumbai, Maharashtra, India · GSTIN 27AABCF4120R1Z9) operates the Folio Room digital library and independent design book marketplace.',
          'Every checkout amount, tax computation (CGST+SGST for intra-state Maharashtra deliveries and IGST for inter-state/digital supplies), and coupon validation is calculated strictly on the server in minor currency units.'
        ]
      },
      {
        heading: '2. Digital eBooks & Reading Licences',
        body: [
          'Purchased eBooks grant a non-exclusive, non-transferable personal licence. Downloads are served exclusively via short-lived signed URLs (5-minute expiry, up to 5 verified downloads per purchase) and watermarked with your order ID and email.',
          'Sample previews cover pages 1 to 3 of published editions and include a reader watermark.'
        ]
      },
      {
        heading: '3. Author Royalties & Content Rights',
        body: [
          'Independent authors retain copyright in their books. Folio Room deducts a transparent 15% platform commission on verified settled net revenue (excluding taxes) and generates itemized payout statements.'
        ]
      }
    ]
  },
  privacy: {
    title: 'Privacy Policy & Data Protection',
    updated: 'Updated December 2026',
    sections: [
      {
        heading: '1. Data We Collect',
        body: [
          'We collect only the account, shipping address, and order metadata needed to fulfil physical shipments, issue GST tax invoices, verify webhook payments, and deliver signed eBook downloads.',
          'Card numbers, UPI credentials, and bank details never touch Folio Room servers; payments are handled via Razorpay or Stripe hosted/tokenized flows.'
        ]
      },
      {
        heading: '2. Cookies & Session Security',
        body: [
          'We set strictly-necessary HTTP-only session cookies and CSRF tokens to protect authenticated sessions, shopping carts, and library entitlements. Optional currency/theme preferences are stored only after cookie acknowledgement.'
        ]
      },
      {
        heading: '3. Data Retention & Export',
        body: [
          'Tax invoices and payment audit logs are retained for statutory compliance under Indian GST law. Contact privacy@folioroom.test for account deletion or data export requests.'
        ]
      }
    ]
  },
  refunds: {
    title: 'Refund & Cancellation Policy',
    updated: 'Updated December 2026',
    sections: [
      {
        heading: '1. Digital eBooks',
        body: [
          'Once a digital eBook entitlement is accessed in the full browser reader or downloaded via a signed PDF link, the purchase is non-refundable except in cases of duplicate billing or corrupted files.'
        ]
      },
      {
        heading: '2. Physical Hardcover & Paperback Editions',
        body: [
          'Unopened physical editions or items damaged in transit may be cancelled before dispatch or returned within 14 days of delivery for a full refund through the original payment gateway (Razorpay or Stripe).'
        ]
      },
      {
        heading: '3. Automatic Entitlement Revocation',
        body: [
          'Approved refunds update order status on the server, record an immutable refund ledger entry, and revoke associated digital entitlements.'
        ]
      }
    ]
  },
  shipping: {
    title: 'Shipping & Fulfilment Policy',
    updated: 'Updated December 2026',
    sections: [
      {
        heading: '1. Domestic Dispatch (India)',
        body: [
          'Physical hardcovers and paperbacks ship from our Mumbai bindery partner within 2 business days via tracked courier. Standard shipping across India is complimentary on orders over ₹2,500.'
        ]
      },
      {
        heading: '2. International Dispatch & Duties',
        body: [
          'International shipments arrive in 7–14 business days depending on destination customs clearance. Tracking numbers are issued on the My Library & Orders page as soon as an order is marked Fulfilled.'
        ]
      },
      {
        heading: '3. Instant Digital Delivery',
        body: [
          'eBook editions unlock immediately in My Library upon payment webhook verification and simultaneously deliver a transactional receipt email.'
        ]
      }
    ]
  },
  contact: {
    title: 'Contact & Seller Disclosure',
    updated: 'Folio Room Press Pvt Ltd',
    sections: [
      {
        heading: 'Registered Office',
        body: [
          'Folio Room Press Pvt Ltd, 404 Kala Ghoda Chambers, Fort, Mumbai 400001, Maharashtra, India.',
          'GSTIN: 27AABCF4120R1Z9 · Support: support@folioroom.test · Author Relations: curatorial@folioroom.test'
        ]
      },
      {
        heading: 'Order & Payout Inquiries',
        body: [
          'For order refunds or damaged shipments, quote your Folio Room order number (`FR-...`) from My Library. Authors with verified accounts can inspect net earnings and payout batches from the Author Studio.'
        ]
      }
    ]
  }
};

export const LegalPage: React.FC<LegalPageProps> = ({ kind }) => {
  const doc = CONTENT[kind];

  return (
    <>
      <TopBar />
      <main className="subpage-shell">
        <div className="max-w-3xl mx-auto space-y-8 pb-16">
          <div>
            <Link to="/" className="text-xs underline inline-block mb-3" style={{ color: 'var(--mute-aa)' }}>
              ← Back to 3D Orbit
            </Link>
            <div className="text-xs uppercase tracking-[0.12em] font-medium" style={{ color: 'var(--mute-aa)' }}>
              {doc.updated}
            </div>
            <h1 className="font-tight font-semibold text-3xl md:text-4xl mt-1">{doc.title}</h1>
          </div>

          <div className="space-y-6">
            {doc.sections.map((sec) => (
              <section
                key={sec.heading}
                className="p-6 rounded-2xl border space-y-2.5"
                style={{ background: 'var(--surface)', borderColor: 'var(--line)' }}
              >
                <h2 className="font-tight font-semibold text-lg">{sec.heading}</h2>
                {sec.body.map((p, idx) => (
                  <p key={idx} className="text-sm leading-relaxed" style={{ color: 'var(--mute-aa)' }}>
                    {p}
                  </p>
                ))}
              </section>
            ))}
          </div>

          <nav
            aria-label="Legal navigation"
            className="flex flex-wrap gap-3 pt-4 border-t text-xs"
            style={{ borderColor: 'var(--line)', color: 'var(--mute-aa)' }}
          >
            <Link to="/terms" className="underline hover:opacity-100">
              Terms of Sale
            </Link>
            <Link to="/privacy" className="underline hover:opacity-100">
              Privacy Policy
            </Link>
            <Link to="/refunds" className="underline hover:opacity-100">
              Refund Policy
            </Link>
            <Link to="/shipping" className="underline hover:opacity-100">
              Shipping Policy
            </Link>
            <Link to="/contact" className="underline hover:opacity-100">
              Contact &amp; GST Info
            </Link>
          </nav>
        </div>
      </main>
    </>
  );
};
