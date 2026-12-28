interface OrderUstaadLogoProps {
    variant?: 'dark' | 'light' | 'thermal';
    size?: number;
    showWordmark?: boolean;
    showTagline?: boolean;
  }
  
  export default function OrderUstaadLogo({
    variant = 'dark',
    size = 34,
    showWordmark = true,
    showTagline = false,
  }: OrderUstaadLogoProps) {
    const isThermal = variant === 'thermal';
    const isDark = variant === 'dark';
  
    const receiptFill = isThermal ? 'none' : isDark ? '#E5B35C' : '#121110';
    const receiptStroke = isThermal ? '#000000' : 'none';
    const glyphColor = isThermal ? '#000000' : isDark ? '#1A1206' : '#E5B35C';
    const orderTextColor = isThermal ? '#000000' : isDark ? '#F5F0E8' : '#121110';
    const ustaadTextColor = isThermal ? '#000000' : isDark ? '#E5B35C' : '#9A6410';
  
    return (
      <span className="inline-flex items-center gap-2.5 select-none">
        <svg
          width={size}
          height={Math.round(size * 1.15)}
          viewBox="0 0 100 116"
          aria-hidden="true"
          className="shrink-0"
        >
          <path
            d="M12 8H88V108L78.5 98.5L69 108L59.5 98.5L50 108L40.5 98.5L31 108L21.5 98.5L12 108Z"
            fill={receiptFill}
            stroke={receiptStroke}
            strokeWidth={isThermal ? 7 : 0}
            strokeLinejoin="miter"
          />
          <line
            x1="34"
            y1="30"
            x2="66"
            y2="30"
            stroke={glyphColor}
            strokeWidth="9"
            strokeLinecap="round"
          />
          <path
            d="M31 46V63C31 73.5 39.5 82 50 82C60.5 82 69 73.5 69 63V46"
            fill="none"
            stroke={glyphColor}
            strokeWidth="10"
            strokeLinecap="round"
          />
        </svg>
  
        {showWordmark && (
          <span className="flex flex-col leading-none text-left">
            <span
              style={{
                fontSize: Math.round(size * 0.65),
                fontWeight: 800,
                letterSpacing: '-0.03em',
              }}
            >
              <span style={{ color: orderTextColor }}>Order</span>
              <span style={{ color: ustaadTextColor }}>Ustaad</span>
            </span>
            {showTagline && (
              <span
                style={{
                  fontSize: Math.max(10, Math.round(size * 0.28)),
                  color: isDark ? '#a9b8ac' : '#52525b',
                  marginTop: 4,
                  fontWeight: 500,
                }}
              >
                Order to bill, done like a pro.
              </span>
            )}
          </span>
        )}
      </span>
    );
  }