const button = document.getElementById('copy')
button?.addEventListener('click', async () => {
  const status = document.getElementById('copied')
  try {
    await navigator.clipboard.writeText(button.dataset.url)
    status.textContent = 'Link kopiert.'
  } catch {
    status.textContent = 'Bitte die Adresse aus der Browserzeile kopieren.'
  }
})
