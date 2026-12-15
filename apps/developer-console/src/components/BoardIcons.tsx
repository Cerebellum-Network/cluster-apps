import type { SVGProps } from 'react';

/** The icons of mockup board dv_01, as drawn there (decorative: hidden from assistive tech). */
export const DiscordIcon = (props: SVGProps<SVGSVGElement>) => (
  <svg
    width="20"
    height="16"
    viewBox="0 0 15 12"
    aria-hidden="true"
    style={{ flex: 'none', display: 'block' }}
    {...props}
  >
    <path
      fill="currentColor"
      d="M12.589 1.56A11.64 11.64 0 0 0 9.685.667a7.977 7.977 0 0 0-.372.756 10.813 10.813 0 0 0-3.222 0 8.01 8.01 0 0 0-.372-.756c-1.003.17-1.98.472-2.906.895C.976 4.281.477 6.932.727 9.546c1.076.795 2.28 1.4 3.56 1.787.289-.388.544-.799.763-1.23a7.575 7.575 0 0 1-1.2-.573c.1-.073.198-.148.294-.221a8.365 8.365 0 0 0 7.12 0c.096.078.195.154.294.221a7.602 7.602 0 0 1-1.203.575c.219.43.474.841.762 1.228a11.65 11.65 0 0 0 3.564-1.786c.292-3.031-.5-5.658-2.092-7.987ZM5.366 7.938c-.694 0-1.268-.63-1.268-1.404 0-.775.554-1.410 1.266-1.410.711 0 1.28.635 1.268 1.410-.012.774-.559 1.404-1.266 1.404Zm4.676 0c-.696 0-1.267-.63-1.267-1.404 0-.775.554-1.410 1.267-1.410.713 0 1.277.635 1.265 1.410-.012.774-.558 1.404-1.265 1.404Z"
    ></path>
  </svg>
);

export const InferenceIcon = (props: SVGProps<SVGSVGElement>) => (
  <svg
    width="30"
    height="30"
    viewBox="0 0 36 36"
    aria-hidden="true"
    style={{ flex: 'none', display: 'block', color: '#5865F2' }}
    {...props}
  >
    <rect fill="none" stroke="currentColor" width="22" height="22" x="7" y="7" strokeWidth="1.5" rx="4.5"></rect>
    <line x1="12" y1="2" x2="12" y2="7" stroke="currentColor" strokeWidth="1.5"></line>
    <line x1="12" y1="29" x2="12" y2="34" stroke="currentColor" strokeWidth="1.5"></line>
    <line x1="18" y1="2" x2="18" y2="7" stroke="currentColor" strokeWidth="1.5"></line>
    <line x1="18" y1="29" x2="18" y2="34" stroke="currentColor" strokeWidth="1.5"></line>
    <line x1="24" y1="2" x2="24" y2="7" stroke="currentColor" strokeWidth="1.5"></line>
    <line x1="24" y1="29" x2="24" y2="34" stroke="currentColor" strokeWidth="1.5"></line>
    <line x1="2" y1="12" x2="7" y2="12" stroke="currentColor" strokeWidth="1.5"></line>
    <line x1="29" y1="12" x2="34" y2="12" stroke="currentColor" strokeWidth="1.5"></line>
    <line x1="2" y1="18" x2="7" y2="18" stroke="currentColor" strokeWidth="1.5"></line>
    <line x1="29" y1="18" x2="34" y2="18" stroke="currentColor" strokeWidth="1.5"></line>
    <line x1="2" y1="24" x2="7" y2="24" stroke="currentColor" strokeWidth="1.5"></line>
    <line x1="29" y1="24" x2="34" y2="24" stroke="currentColor" strokeWidth="1.5"></line>
    <path
      d="M18 11.5c0 0 .4 6.1-6.1 6.5 6.5.4 6.1 6.5 6.1 6.5s-.4-6.1 6.1-6.5c-6.5-.4-6.1-6.5-6.1-6.5Z"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="round"
    ></path>
  </svg>
);

export const SandboxesIcon = (props: SVGProps<SVGSVGElement>) => (
  <svg
    width="30"
    height="30"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    style={{ flex: 'none', display: 'block', color: '#7A4FD1' }}
    {...props}
  >
    <rect x="6" y="6" width="12" height="12" rx="2"></rect>
    <rect x="9.5" y="9.5" width="5" height="5" rx="0.5"></rect>
    <path d="M9 2.5v3.5M15 2.5v3.5M9 18v3.5M15 18v3.5M2.5 9h3.5M2.5 15h3.5M18 9h3.5M18 15h3.5"></path>
  </svg>
);

export const StorageIcon = (props: SVGProps<SVGSVGElement>) => (
  <svg
    width="33"
    height="30"
    viewBox="0 0 38 29"
    aria-hidden="true"
    style={{ flex: 'none', display: 'block', color: '#1F9D63' }}
    {...props}
  >
    <path
      d="M6.25415 13.3371V13.2515H7.25415C7.31809 13.2515 7.38176 13.2524 7.44516 13.2543C7.66366 11.6446 8.14354 9.64623 9.19625 7.91521C10.5234 5.73296 12.756 4 16.3233 4C18.7076 4 20.4981 4.81149 21.7972 6.07693C23.0714 7.31823 23.8108 8.93436 24.2437 10.4665C24.4895 11.3363 24.6426 12.2007 24.7362 12.9909C25.8141 11.9297 27.4506 11.0385 29.8495 11.0385C31.2681 11.0385 32.4415 11.3528 33.4017 11.8416L33.4031 11.8423C35.655 12.9932 37 15.3454 37 17.8312V18.6029C37 23.4701 33.0499 27.4163 28.1808 27.4163H6.86335C3.62577 27.4163 1 24.7935 1 21.5565V19.6226C1 16.5122 3.24401 13.8341 6.25415 13.3371Z"
      stroke="currentColor"
      strokeWidth="2"
      fill="none"
    ></path>
    <path
      d="M31.9946 14.8376C31.9946 14.8376 24.3322 15.4871 24.3322 0C24.3322 0 24.4134 14.8696 17 14.8696C17 14.8696 24.5 15.8438 24.5 24C24.5 24 24.5 14.8376 32 14.8376H31.9946Z"
      fill="white"
      stroke="currentColor"
      strokeWidth="1.5"
    ></path>
  </svg>
);

export const DeliveryIcon = (props: SVGProps<SVGSVGElement>) => (
  <svg
    width="30"
    height="30"
    viewBox="0 0 38 38"
    aria-hidden="true"
    style={{ flex: 'none', display: 'block', color: '#C77C02' }}
    {...props}
  >
    <path
      fill="none"
      stroke="currentColor"
      strokeLinejoin="round"
      strokeWidth="2"
      d="M5.066 5.07 19.002 2.24 32.898 5.07l2.856 13.870-2.856 13.867L19 35.636 5.066 32.807 2.246 18.94l2.82-13.87Z"
    ></path>
    <rect
      fill="none"
      stroke="currentColor"
      width="21.284"
      height="5.787"
      x="8.428"
      y="10.176"
      strokeWidth="1.5"
      rx="1.992"
    ></rect>
    <rect
      fill="none"
      stroke="currentColor"
      width="21.284"
      height="5.787"
      x="8.428"
      y="16.047"
      strokeWidth="1.5"
      rx="1.992"
    ></rect>
    <rect
      fill="none"
      stroke="currentColor"
      width="21.284"
      height="5.787"
      x="8.428"
      y="21.833"
      strokeWidth="1.5"
      rx="1.992"
    ></rect>
    <circle cx="11.34" cy="13.0" r="1.1" fill="none" stroke="currentColor"></circle>
    <circle cx="15.81" cy="13.0" r="1.1" fill="none" stroke="currentColor"></circle>
    <circle cx="20.29" cy="13.0" r="1.1" fill="none" stroke="currentColor"></circle>
  </svg>
);

export const SearchIcon = (props: SVGProps<SVGSVGElement>) => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 16 16"
    aria-hidden="true"
    style={{ flex: 'none', display: 'block' }}
    {...props}
  >
    <circle cx="7" cy="7" r="5" fill="none" stroke="#818083" strokeWidth="1.6"></circle>
    <path d="M11 11l3.5 3.5" stroke="#818083" strokeWidth="1.6" strokeLinecap="round"></path>
  </svg>
);
