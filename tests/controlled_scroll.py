"""Isolated native test instrumentation. Never included in the shipping page."""
SITE = '  function schedule(){if(!frame&&store)frame=requestAnimationFrame(update)}'
STEP = """
  window.advanceFlowProbe=()=>{
    if(!store||!frame)throw Error('scroll has not queued a viewport update');
    cancelAnimationFrame(frame);
    update();
  };
"""


def instrument(page):
    if page.count(SITE) != 1 or 'window.advanceFlowProbe' in page:
        raise ValueError('Missing, ambiguous or already instrumented flow scheduler')
    return page.replace(SITE, SITE + STEP)


def check_dispatch(output, controlled):
    counts = [line for line in output.splitlines() if line.startswith('continuous frame callbacks ')]
    steps = [line for line in output.splitlines() if line.startswith('controlled scroll steps ')]
    if controlled:
        if counts or steps != ['controlled scroll steps 15']:
            raise ValueError('Expected fifteen controlled steps, never a visible-frame result')
    elif steps or len(counts) != 1 or int(counts[0].split()[-1]) < 1:
        raise ValueError('Expected real macOS WebView animation frames')
