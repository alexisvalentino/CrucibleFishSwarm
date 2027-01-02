export function Logo() {
  return (
    <span role="img" aria-label="CrucibleFish" className="flex items-center gap-2 px-1.5">
      <img src="/favicon.svg?v=8" width={22} height={22} alt="" aria-hidden="true" className="shrink-0" />
      <span className="hidden text-[14px] font-semibold tracking-[-0.02em] text-tv-ink sm:inline">CrucibleFish</span>
    </span>
  )
}
