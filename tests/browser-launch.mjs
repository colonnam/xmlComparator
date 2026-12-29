import { chromium, firefox, webkit } from 'playwright'

export async function launchBrowser() {
  const name = process.env.BROWSER || 'chromium'
  const browser = { chromium, firefox, webkit }[name]
  if (!browser) throw new Error(`Navigateur inconnu : ${name}`)
  const options = { headless: true }
  if (name === 'chromium' && process.env.CHROME_PATH) options.executablePath = process.env.CHROME_PATH
  return browser.launch(options)
}
