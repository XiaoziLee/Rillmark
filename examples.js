// Keep the selected view when switching examples. Without JS the first note
// and both downloads are still usable, with no inert controls.
{
  const pages = Array.from(document.querySelectorAll('#pages article'));
  const buttons = Array.from(document.querySelectorAll('.switcher button'));
  const hints = document.querySelectorAll('.hint p');
  const toggle = document.getElementById('toggle');
  const file = document.getElementById('file');
  let source = false;
  function select(index) {
    pages.forEach((page, i) => {
      page.hidden = hints[i].hidden = i !== index;
      buttons[i].setAttribute('aria-pressed', String(i === index));
      page.querySelector('pre').hidden = !source;
      page.querySelector('.rendered').hidden = source;
    });
    file.textContent = pages[index].dataset.file;
    toggle.setAttribute('aria-pressed', String(source));
  }
  buttons.forEach((button,i) => button.addEventListener('click', () => select(i)));
  toggle.addEventListener('click', () => {
    source = !source;
    select(pages.findIndex(page => !page.hidden));
  });
  toggle.hidden = false;
  document.querySelector('.switcher').hidden = false;
}
