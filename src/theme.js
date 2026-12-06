try {
  const theme = localStorage.getItem('archive-theme');
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
} catch { /* A browser may disable local storage. */ }
