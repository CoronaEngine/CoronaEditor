import { onScopeDispose } from 'vue'

// Resolve lazy-mounted controls without guessing a frame delay.
export function useGuideTarget() {
  let clear = () => {}
  onScopeDispose(() => clear())

  function reveal(selector: string) {
    clear()
    return new Promise<boolean>(resolve => {
      const observer = new MutationObserver(check)
      let highlighted: HTMLElement | null = null
      let timer = window.setTimeout(() => clear(), 3500)
      clear = () => {
        observer.disconnect()
        window.clearTimeout(timer)
        highlighted?.removeAttribute('data-edu-highlight')
        resolve(false)
      }
      function check() {
        const element = document.querySelector<HTMLElement>(selector)
        if (!element || element.matches(':disabled')) return
        observer.disconnect()
        window.clearTimeout(timer)
        element.scrollIntoView({ block: 'center', inline: 'nearest' })
        element.focus({ preventScroll: true })
        if (element instanceof HTMLInputElement) element.select()
        element.setAttribute('data-edu-highlight', '')
        highlighted = element
        timer = window.setTimeout(() => clear(), 6000)
        resolve(true)
      }
      observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['disabled'] })
      check()
    })
  }
  return { reveal, clear: () => clear() }
}
