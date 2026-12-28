// The 2D art and Icons sections show one project at a time. Their tabs are radio buttons, so they work without
// this script. The script adds two things: a link to a project (art#sword-sorcery), or to something inside one,
// opens that project, and changing project further down the page brings the top of its tabs back into view.
(() => {
  const boxes = [...document.querySelectorAll('.art-projects')];
  const picksIn = box => [...box.querySelectorAll('.art-project-pick')];
  const panel = pick => document.getElementById(`project-${pick.value}`);

  const follow = () => {
    const target = location.hash.length > 1 && document.getElementById(decodeURIComponent(location.hash.slice(1)));
    if (!target) return;
    for (const box of boxes) {
      const pick = picksIn(box).find(pick => pick.value === target.id || panel(pick).contains(target));
      if (!pick) continue;
      pick.checked = true;
      (pick.value === target.id ? box : target).scrollIntoView();
      return;
    }
  };
  addEventListener('hashchange', follow);
  follow();

  for (const box of boxes) {
    box.addEventListener('change', event => {
      if (event.target.matches('.art-project-pick') && box.getBoundingClientRect().top < 0) box.scrollIntoView();
    });
  }
})();
