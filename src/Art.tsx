export function Logo() {
  return (
    <svg viewBox="0 0 64 64" width="35" height="35" aria-hidden>
      <rect width="64" height="64" rx="15" fill="#58e9bb" />
      <path
        d="M19 17V47M19 30Q33 30 33 17"
        fill="none"
        stroke="#0a2e31"
        strokeWidth="4"
      />
      <g fill="#0a2e31">
        <circle cx="19" cy="17" r="5" />
        <circle cx="19" cy="47" r="5" />
        <circle cx="33" cy="17" r="5" />
        <path d="M31 26L53 39 31 52Z" />
      </g>
    </svg>
  );
}

export function Stack() {
  return (
    <svg className="art" viewBox="0 0 410 250" fill="none" aria-hidden>
      <defs>
        <pattern id="grid" width="68" height="36" patternUnits="userSpaceOnUse">
          <path
            d="M0 0L68 36M68 0L0 36"
            stroke="#5cdecb"
            strokeWidth=".7"
            opacity=".22"
          />
        </pattern>
        <linearGradient id="lid" x2=".75" y2="1">
          <stop stopColor="#cafbe6" />
          <stop offset="1" stopColor="#37e7ba" />
        </linearGradient>
        <linearGradient id="side" x2="1" y2="1">
          <stop stopColor="#32b6a0" />
          <stop offset="1" stopColor="#126c69" />
        </linearGradient>
        <linearGradient id="front">
          <stop stopColor="#20e1bc" />
          <stop offset="1" stopColor="#83fdcf" />
        </linearGradient>
        <linearGradient id="tray" x1="0" x2="1" y2=".5">
          <stop stopColor="#258381" />
          <stop offset="1" stopColor="#103b46" />
        </linearGradient>
        <radialGradient id="glow">
          <stop stopColor="#08fbb8" stopOpacity=".52" />
          <stop offset="1" stopColor="#30ffd8" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="410" height="250" fill="url(#grid)" />
      <ellipse cx="237" cy="163" rx="167" ry="93" fill="url(#glow)" />
      <g stroke="#69fcd3" strokeWidth="1.2">
        <path
          d="M35 91L142 147M120 238L181 206M308 119L396 73M296 186L352 215H410"
          opacity=".63"
        />
        <path
          d="M134 175V72L235 18L337 72V175"
          strokeDasharray="4 6"
          opacity=".38"
        />
        {[
          [35, 91],
          [120, 238],
          [396, 73],
          [352, 215],
          [134, 72],
          [337, 72],
        ].map(([x, y]) => (
          <circle key={x} cx={x} cy={y} r="3" fill="#8cfdd4" />
        ))}
        {[26, 0].map((d) => (
          <g key={d} transform={"translate(0 " + d + ")"}>
            <path d="M148 139V153L235 200L322 153V139" fill="url(#tray)" />
            <path d="M148 139L235 93L322 139L235 186Z" fill="#164952" />
            <path d="M235 186V200M160 152L174 159" strokeWidth="2" />
            <circle cx="187" cy="166" r="1.7" fill="#a7ffda" />
          </g>
        ))}
        <path
          d="M167 76L235 40L303 76V136L235 173L167 136Z"
          fill="url(#side)"
        />
        <path d="M235 112L303 76V136L235 173Z" fill="url(#front)" />
        <path
          d="M167 76L235 40L303 76L235 112Z"
          fill="url(#lid)"
          stroke="#cbffec"
          strokeWidth="2"
        />
        <path
          d="M201 58L269 94V113L282 106V87L215 51"
          fill="#189d89"
          opacity=".7"
          stroke="none"
        />
        <path
          d="M190 100L216 129L190 131Z"
          fill="#ccffea"
          stroke="#ccffea"
          strokeWidth="2.5"
          strokeLinejoin="round"
        />
        <path d="M235 112V173" stroke="#cbffec" strokeWidth="2" />
      </g>
    </svg>
  );
}

export function Mark({ image }: { image: string }) {
  if (image.startsWith("nginx"))
    return (
      <svg width="40" height="40" viewBox="0 0 40 40" aria-hidden>
        <path fill="#099961" d="M20 1L37 10.5V29.5L20 39L3 29.5V10.5Z" />
        <path
          d="M13.5 28V12L26.5 28V12"
          fill="none"
          stroke="white"
          strokeLinejoin="round"
          strokeLinecap="round"
          strokeWidth="4"
        />
      </svg>
    );
  if (image.startsWith("redis"))
    return (
      <svg width="40" height="40" viewBox="0 0 40 40" aria-hidden>
        {[14, 7, 0].map((d) => (
          <g key={d} transform={"translate(0 " + d + ")"}>
            <path d="M2 10V15L20 23L38 15V10" fill="#bf3145" />
            <path d="M2 10L20 2L38 10L20 18Z" fill="#fa5362" />
          </g>
        ))}
        <ellipse fill="white" cx="14" cy="11" rx="4" ry="2" />
        <path
          fill="white"
          d="M20 8L28 8L25 13ZM20 4L21 6L25 6L21 7L18 8L18 6L15 6Z"
        />
      </svg>
    );
  return (
    <svg width="40" height="40" viewBox="0 0 40 40" aria-hidden>
      <rect x="2" y="2" width="36" height="36" rx="10" fill="#e5ecff" />
      <path
        d="M10 18H29L23 12M30 23H11L17 29"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
        stroke="#436bd6"
      />
    </svg>
  );
}
