interface BrandLogoProps {
  inverse?: boolean;
}

export default function BrandLogo({ inverse = false }: BrandLogoProps) {
  return (
    <span className={`brand-logo ${inverse ? 'brand-logo--inverse' : ''}`}>
      <img className="brand-logo__mark" src="/promise-line-mark.png" alt="" />
      <span className="brand-logo__wordmark">
        <span className="brand-logo__name">Promise<span>Line</span></span>
        <span className="brand-logo__tagline">AI CALLING AGENT</span>
      </span>
    </span>
  );
}
