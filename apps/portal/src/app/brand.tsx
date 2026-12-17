// Keep the three silhouettes aligned with the maskable variant in icon.svg.
export function CloserMark({ size = 40 }: { readonly size?: number }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" className="closer-symbol" aria-hidden="true"
      width={size} height={size} viewBox="64 80 1120 1120">
      <path fill="#fa3532" d="M548 166h602L949 438H550c-66 0-124 50-130 116l-9 89q-2 24-22 7l-57-55-34 18-120 119-44 99C111 775 100 712 100 651c0-251 204-485 448-485Z" />
      <path fill="#fb7357" d="M134 831c1-85 51-159 135-202l50-26-3 38c-10 127 91 237 221 237h189q10 0 17-9l120-151c9-12 27-7 25 11l-11 131h201L948 1034c-40 53-83 79-147 79H506c-161 0-308-123-372-282Z" />
      <path fill="#fa3532" d="M534 524c0-19 20-30 36-21l191 115c17 10 17 34 0 44L570 777c-16 10-36-2-36-21Z" />
    </svg>
  );
}
