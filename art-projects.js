// The 2D art section shows one project at a time. Its tabs are radio buttons, so they work without this script.
// The script adds two things: a link to a project (art#sword-sorcery), or to something inside one, opens that
// project, and changing project further down the page brings the top of the section back into view.
(() => {
  const box = document.querySelector('.art-projects');
  if (!box) return;
  const picks = [...box.querySelectorAll('.art-project-pick')];
  const panel = pick => document.getElementById(`project-${pick.value}`);

  const follow = () => {
    const target = location.hash.length > 1 && document.getElementById(decodeURIComponent(location.hash.slice(1)));
    if (!target) return;
    const pick = picks.find(pick => pick.value === target.id || panel(pick).contains(target));
    if (!pick) return;
    pick.checked = true;
    (pick.value === target.id ? box : target).scrollIntoView();
  };
  addEventListener('hashchange', follow);
  follow();

  box.addEventListener('change', event => {
    if (picks.includes(event.target) && box.getBoundingClientRect().top < 0) box.scrollIntoView();
  });
})();
