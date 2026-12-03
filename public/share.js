const button = document.getElementById('copy')
button?.addEventListener('click', async () => {
  const input = document.getElementById('family-link'),
    status = document.getElementById('copied')
  try {
    await navigator.clipboard.writeText(input.value)
    status.textContent = 'Link kopiert.'
  } catch {
    input.select()
    status.textContent = 'Bitte den markierten Link kopieren.'
  }
})
