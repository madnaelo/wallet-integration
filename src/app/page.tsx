import { BRAND } from "@/lib/brand";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Personal Crypto Swap Aggregator",
  description:
    "Compare crypto swap routes, review quotes safely, save swap history, and receive price alerts without giving up custody of your wallet.",
  alternates: {
    canonical: "/"
  },
  openGraph: {
    title: BRAND.name,
    description:
      "Compare crypto swap routes, save useful history, and receive price alerts while your wallet stays in control.",
    url: "/",
    images: [BRAND.socialImage]
  },
  twitter: {
    card: "summary_large_image",
    title: BRAND.name,
    description: "Review crypto swap quotes, costs and price alerts while keeping custody of your wallet.",
    images: [BRAND.socialImage]
  }
};

const features = [
  {
    title: "Explore Market Radar",
    body: "Understand observed supply and demand zones, liquidity persistence and absorption. The public experience is synthetic; it is not a trading signal or a guaranteed prediction.",
    ctaHref: "/market-radar",
    ctaLabel: "Explore Market Radar"
  },
  {
    title: "Compare swap prices",
    body: "Check available routes before you swap, including expected receive amount, service fee, network cost, and minimum received."
  },
  {
    title: "Save your history",
    body: "Sign a simple message to save and load your past swap previews and submitted swaps for the same wallet."
  },
  {
    title: "Watch favorite pairs",
    body: "Save token pairs with target prices and receive alerts when the market reaches your chosen level."
  },
  {
    title: "Reverse-swap alerts",
    body: "Get notified when a past swap may be worth reviewing in the reverse direction, including loss-protection alerts."
  },
  {
    title: "Limit orders",
    body: "Set exact signed order terms for supported pairs. Automatic execution is allowed only when a protocol can verify your signature and limits.",
    ctaHref: "/limit-orders",
    ctaLabel: "Open Limit Orders"
  }
];

const safetyPoints = [
  "Connecting a wallet lets " + BRAND.name + " read your public wallet address.",
  "Signing in only proves that the wallet is yours, so your history and alerts can be saved for that wallet.",
  BRAND.name + " never asks for your seed phrase or private key.",
  "Ordinary swaps require transaction approval in your wallet. A signed limit order can execute later within the terms you authorized, without another approval prompt.",
  "You can review tokens, amounts, recipient, fees, slippage, and network cost before confirming."
];

export default function IntroPage() {
  return (
    <main className="introPage">
      <section className="introHero" aria-labelledby="intro-title">
        <div className="introHeroMedia" aria-hidden="true">
          <Image
            src="/intro-swap-preview.png"
            alt=""
            fill
            priority
            sizes="100vw"
            className="introHeroImage"
          />
        </div>
        <div className="introHeroShade" aria-hidden="true" />
        <div className="introHeroCopy">
          <p className="introEyebrow">Non-custodial swap assistant</p>
          <h1 id="intro-title">{BRAND.name}</h1>
          <p className="introLead">
            Your personal swap assistant. Compare prices, review costs, save useful history, and receive price alerts
            while keeping custody of your wallet. Review each swap before approving it in your wallet. Signed limit
            orders can execute later within the terms you authorized.
          </p>
          <div className="introActions">
            <Link href="/business" className="introSecondaryAction introTextLink">For teams</Link>
            <Link className="btn btnPrimary introPrimaryAction" href="/swap">
              Open Swap
            </Link>
            <Link className="btn introSecondaryAction" href="/fees">
              Fees & Risks
            </Link>
          </div>
        </div>
      </section>

      <section className="introSafetyBand" aria-labelledby="safety-title">
        <div className="introSectionHeader introSafetyHeader">
          <h2 id="safety-title">Designed For Wallet Safety</h2>
          <p>
            Your wallet stays in control. {BRAND.name} helps you compare and remember, but only your wallet can approve
            movement of funds.
          </p>
        </div>
        <ul className="introSafetyList">
          {safetyPoints.map((point) => (
            <li key={point}>{point}</li>
          ))}
        </ul>
      </section>

      <section className="introSection" aria-labelledby="features-title">
        <div className="introSectionHeader">
          <h2 id="features-title">What {BRAND.name} Helps You Do</h2>
          <p>
            Built for people who want simple swap decisions without handing control to an app.
          </p>
        </div>
        <div className="introFeatureGrid">
          {features.map((feature) => (
            <article className="introFeature" key={feature.title}>
              <h3>{feature.title}</h3>
              <p>{feature.body}</p>
              {feature.ctaHref ? (
                <Link className="btn introFeatureAction" href={feature.ctaHref}>
                  {feature.ctaLabel}
                </Link>
              ) : null}
            </article>
          ))}
        </div>
      </section>

      <section className="introSection" aria-labelledby="coverage-title">
        <div className="introSectionHeader">
          <h2 id="coverage-title">Available Swaps and Costs</h2>
          <p>
            Live swap quotes currently use 0x for supported tokens on the same EVM network, such as Ethereum,
            Base and Arbitrum. Cross-network, native Bitcoin and Solana swaps are currently unavailable.
            A listed token does not guarantee a route: liquidity and provider availability determine the quote.
          </p>
          <p>
            Review the service fee, network cost and minimum received before approving.
            {" "}<Link className="introTextLink" href="/fees">Read fees and risks</Link>, {" "}
            <Link className="introTextLink" href="/guides">browse the integration guides</Link>, or {" "}
            <Link className="introTextLink" href="/demo">try the synthetic demo without a wallet</Link>.
          </p>
        </div>
      </section>

      <section className="introSection introLimitOrders" aria-labelledby="limit-orders-title">
        <div>
          <h2 id="limit-orders-title">Limit Orders With Guardrails</h2>
          <p>
            Limit Orders use clear risk acceptance and exact terms approved in your wallet. If a pair cannot be handled
            safely as an automatic order, {BRAND.name} keeps it as an alert for you to review and approve yourself.
          </p>
        </div>
      </section>

      <footer className="siteFooter">
        <span>{BRAND.name} is non-custodial. Review every wallet request before signing.</span>
        <nav aria-label="Information and legal links">
          <Link href="/fees">Fees & Risks</Link>
          <Link href="/terms">Terms</Link>
          <Link href="/privacy">Privacy</Link>
          <Link href={BRAND.supportPath}>Contact</Link>
        </nav>
      </footer>
    </main>
  );
}
