/**
 * Logos of the companies behind the video models that BrandLogos does not cover:
 * Kling (made by Kuaishou) and Alibaba (maker of Wan). Like every model here, they run
 * through WaveSpeed, not directly from their makers.
 *
 * Shapes copied unchanged from LobeHub Icons, @lobehub/icons-static-svg 1.104.0 (MIT licence):
 * https://github.com/lobehub/lobe-icons (icons/kling-color.svg, icons/alibaba-color.svg). The logos
 * are trademarks of their owners and are used only to identify the maker of each model.
 */

import { useId } from 'react';
import type { JSX, SVGProps } from 'react';

type LogoProps = SVGProps<SVGSVGElement>;

const base = { viewBox: '0 0 24 24', xmlns: 'http://www.w3.org/2000/svg', 'aria-hidden': true, focusable: false } as const;

const KLING_STOPS = (
  <>
    <stop offset=".095" stopColor="#FFF959" />
    <stop offset=".326" stopColor="#0DF35E" />
    <stop offset=".64" stopColor="#0BF2F9" />
    <stop offset="1" stopColor="#04A6F0" />
  </>
);

/** Kling, Kuaishou's video model line. Its gradients get ids unique to each copy on the page. */
export function KlingLogo(props: LogoProps): JSX.Element {
  const uid = useId().replace(/:/g, '');
  const id = (n: number) => `kling-${n}-${uid}`;
  return (
    <svg {...base} {...props}>
      <path d="M5.412 13.775A23.193 23.193 0 017.41 9.32c3.17-5.492 7.795-8.757 10.33-7.294C12.038-1.266 4.598.944 1.122 6.964A13.378 13.378 0 00.085 9.22c-.259.739.092 1.534.77 1.926l4.557 2.63z" fill={`url(#${id(0)})`} />
      <path d="M18.588 10.164a23.188 23.188 0 01-1.999 4.455c-3.17 5.492-7.795 8.758-10.33 7.294 5.703 3.293 13.143 1.082 16.619-4.938a13.392 13.392 0 001.037-2.255c.259-.738-.092-1.534-.77-1.925l-4.557-2.63z" fill={`url(#${id(1)})`} />
      <path d="M16.59 14.62c3.17-5.492 3.686-11.13 1.15-12.594C15.207.563 10.582 3.83 7.41 9.32c2.074-3.59 5.809-5.315 8.344-3.852 2.534 1.464 2.908 5.56.835 9.151z" fill={`url(#${id(2)})`} />
      <path d="M7.41 9.32c-3.17 5.492-3.686 11.13-1.15 12.593 2.534 1.464 7.159-1.802 10.33-7.294-2.074 3.591-5.809 5.316-8.344 3.852-2.534-1.463-2.908-5.56-.835-9.15z" fill={`url(#${id(3)})`} />
      <defs>
        <radialGradient cx="0" cy="0" gradientTransform="matrix(7.47772 -12.51022 17.14368 10.24728 5.173 13.637)" gradientUnits="userSpaceOnUse" id={id(0)} r="1">
          {KLING_STOPS}
        </radialGradient>
        <radialGradient cx="0" cy="0" gradientTransform="rotate(120.868 6.491 10.491) scale(14.5747 19.9728)" gradientUnits="userSpaceOnUse" id={id(1)} r="1">
          {KLING_STOPS}
        </radialGradient>
        <linearGradient gradientUnits="userSpaceOnUse" id={id(2)} x1="15.578" x2="18.062" y1="1.798" y2="9.861">
          <stop stopColor="#003EFF" />
          <stop offset="1" stopColor="#0BFFE7" />
        </linearGradient>
        <linearGradient gradientUnits="userSpaceOnUse" id={id(3)} x1="8.422" x2="5.938" y1="22.142" y2="14.079">
          <stop stopColor="#003EFF" />
          <stop offset="1" stopColor="#0BFFE7" />
        </linearGradient>
      </defs>
    </svg>
  );
}

/** Alibaba, maker of the Wan video models. */
export function AlibabaLogo(props: LogoProps): JSX.Element {
  return (
    <svg {...base} {...props}>
      <path d="M24 14.014c-2.8 1.512-5.62 2.896-8.759 3.524-.7.139-1.476.139-2.187.043-.678-.085-1.017-.682-.776-1.31.23-.585.536-1.181.93-1.671.852-1.065 1.814-2.034 2.678-3.088a15.75 15.75 0 001.422-2.054c.306-.511.164-1.129-.372-1.384-.897-.437-1.859-.745-2.81-1.075-.11-.043-.274.074-.492.149.273.244.47.425.743.67-2.821.48-5.49 1.16-8.08 2.098-.012.053-.033.095-.023.117.383.585.208 1.032-.35 1.394a2.365 2.365 0 00-.568.522c1.706.5 3.226.213 4.68-.735-.087-.127-.175-.244-.262-.372.546.096.874.394.918.862.011.107-.054.213-.087.32-.077-.086-.175-.17-.24-.267-.045-.064-.056-.138-.088-.245-1.728 1.15-3.587 1.438-5.632.842 0 .404-.022.745.011 1.075.022.287-.098.415-.36.564-.591.362-1.204.735-1.696 1.214-.59.585-.371 1.299.427 1.597.907.34 1.859.35 2.81.234 1.126-.139 2.23-.32 3.456-.49-1.433.67-2.844 1.14-4.33 1.33-1.04.14-2.078.214-3.106-.084-1.476-.415-2.133-1.501-1.75-2.96.361-1.363 1.236-2.449 2.176-3.45 3.139-3.332 7.108-5.024 11.7-5.365 1.072-.074 2.155.064 3.16.511 1.411.639 2.002 1.99 1.313 3.354-.448.905-1.072 1.735-1.695 2.555-.612.809-1.301 1.554-1.946 2.331-.186.234-.361.48-.503.745-.274.5-.088.83.492.778 1.213-.118 2.45-.213 3.62-.511 1.716-.437 3.389-1.054 5.084-1.597.175-.043.339-.107.492-.17z" fill="#FF6003" fillRule="evenodd" />
    </svg>
  );
}
