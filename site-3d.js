(function () {
  function init() {
    var motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
    var reduced = motionQuery.matches
    var canvas = document.getElementById('scene-3d')
    var ctx = canvas && canvas.getContext ? canvas.getContext('2d') : null

    // shared input state
    var pointer = { x: 0, y: 0, tx: 0, ty: 0 } // -1..1, eased
    var scroll = { y: window.scrollY, smooth: window.scrollY, vel: 0 }

    window.addEventListener('pointermove', function (e) {
      pointer.tx = (e.clientX / window.innerWidth) * 2 - 1
      pointer.ty = (e.clientY / window.innerHeight) * 2 - 1
    }, { passive: true })
    window.addEventListener('scroll', function () { scroll.y = window.scrollY }, { passive: true })

    /* ---------------- background cube scene ---------------- */
    if (canvas && ctx) {
      var width = 0, height = 0, dpr = 1, cubes = [], raf = null

      var cubeVertices = [
        [-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1],
        [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1],
      ]
      var cubeEdges = [
        [0, 1], [1, 2], [2, 3], [3, 0],
        [4, 5], [5, 6], [6, 7], [7, 4],
        [0, 4], [1, 5], [2, 6], [3, 7],
      ]

      function resize() {
        width = window.innerWidth
        height = window.innerHeight
        dpr = Math.min(window.devicePixelRatio || 1, 1.5)
        canvas.width = Math.floor(width * dpr)
        canvas.height = Math.floor(height * dpr)
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

        var count = Math.min(14, Math.max(6, Math.round(width / 160)))
        cubes = []
        for (var i = 0; i < count; i += 1) {
          cubes.push({
            x: (Math.random() * 2 - 1) * width * 0.55,
            y: (Math.random() * 2 - 1) * height * 0.5,
            z: 120 + Math.random() * 520,
            size: 24 + Math.random() * 64,
            phase: Math.random() * Math.PI * 2,
            spin: 0.6 + Math.random() * 1.2, // per-cube spin speed
            depth: 0.3 + Math.random() * 0.9, // parallax depth factor
          })
        }
      }

      function rotate(p, ax, ay) {
        var cy = Math.cos(ay), sy = Math.sin(ay)
        var x = p.x * cy - p.z * sy
        var z = p.x * sy + p.z * cy
        var cx = Math.cos(ax), sx = Math.sin(ax)
        var y = p.y * cx - z * sx
        z = p.y * sx + z * cx
        return { x: x, y: y, z: z }
      }

      function project(p) {
        var scale = 900 / (900 + p.z)
        return { x: width / 2 + p.x * scale, y: height / 2 + p.y * scale, scale: scale }
      }

      function draw(time) {
        // ease pointer + scroll
        pointer.x += (pointer.tx - pointer.x) * 0.05
        pointer.y += (pointer.ty - pointer.y) * 0.05
        var prev = scroll.smooth
        scroll.smooth += (scroll.y - scroll.smooth) * 0.08
        scroll.vel += ((scroll.smooth - prev) - scroll.vel) * 0.1

        ctx.clearRect(0, 0, width, height)
        var baseX = reduced ? 0.22 : 0.18 + Math.sin(time * 0.00022) * 0.16 + pointer.y * 0.25
        var baseY = reduced ? 0.45 : time * 0.00014 + pointer.x * 0.35 + scroll.smooth * 0.0009
        var speedBoost = 1 + Math.min(Math.abs(scroll.vel) * 0.08, 2.5)

        cubes.forEach(function (cube) {
          var ox = -pointer.x * 40 * cube.depth
          var oy = -pointer.y * 40 * cube.depth - scroll.smooth * 0.05 * cube.depth

          // wrap vertically so cubes drift past while scrolling
          var span = height * 1.1
          oy = ((oy + span / 2) % span + span) % span - span / 2

          var ay = baseY * cube.spin * (reduced ? 1 : speedBoost) + cube.phase
          var ax = baseX + Math.sin(cube.phase) * 0.25

          var projected = cubeVertices.map(function (v) {
            return project(rotate({
              x: cube.x + ox + v[0] * cube.size,
              y: cube.y + oy + v[1] * cube.size,
              z: cube.z + v[2] * cube.size,
            }, ax, ay))
          })

          var alpha = 0.09 + Math.min(Math.abs(scroll.vel) * 0.01, 0.1)
          ctx.strokeStyle = 'rgba(67, 56, 202, ' + alpha.toFixed(3) + ')'
          ctx.lineWidth = 1
          cubeEdges.forEach(function (edge) {
            var a = projected[edge[0]], b = projected[edge[1]]
            ctx.beginPath()
            ctx.moveTo(a.x, a.y)
            ctx.lineTo(b.x, b.y)
            ctx.stroke()
          })

          ctx.fillStyle = 'rgba(67, 56, 202, 0.16)'
          projected.forEach(function (pt) {
            ctx.beginPath()
            ctx.arc(pt.x, pt.y, Math.max(0.8, pt.scale * 1.5), 0, Math.PI * 2)
            ctx.fill()
          })
        })

        if (!reduced && !document.hidden) raf = window.requestAnimationFrame(draw)
        else raf = null
      }

      function start() {
        if (raf || reduced || document.hidden) return
        raf = window.requestAnimationFrame(draw)
      }
      function stop() {
        if (raf) window.cancelAnimationFrame(raf)
        raf = null
      }

      window.addEventListener('resize', function () { resize(); draw(0); start() })
      document.addEventListener('visibilitychange', function () {
        if (document.hidden) stop(); else start()
      })

      resize()
      draw(0)
      start()

      if (motionQuery.addEventListener) {
        motionQuery.addEventListener('change', function () {
          reduced = motionQuery.matches
          stop(); draw(0); start()
        })
      }
    }

    /* ---------------- hero tilt (unchanged behaviour) ---------------- */
    var hero = document.querySelector('.hero-3d')
    if (hero && !reduced) {
      hero.addEventListener('pointermove', function (e) {
        var r = hero.getBoundingClientRect()
        if (!r.width || !r.height) return
        hero.style.setProperty('--hero-ry', (((e.clientX - r.left) / r.width - 0.5) * 10).toFixed(2) + 'deg')
        hero.style.setProperty('--hero-rx', ((0.5 - (e.clientY - r.top) / r.height) * 8).toFixed(2) + 'deg')
      })
      hero.addEventListener('pointerleave', function () {
        hero.style.setProperty('--hero-rx', '0deg')
        hero.style.setProperty('--hero-ry', '0deg')
      })
    }

    /* ---------------- card tilt + scroll reveal ---------------- */
    if (reduced) return

    document.documentElement.classList.add('js-anim')
    var targets = document.querySelectorAll('.card, .step, .shot, .docs a, .contact-link')

    var io = 'IntersectionObserver' in window
      ? new IntersectionObserver(function (entries) {
          entries.forEach(function (entry) {
            if (entry.isIntersecting) {
              entry.target.classList.add('in')
              io.unobserve(entry.target)
            }
          })
        }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' })
      : null

    targets.forEach(function (el, i) {
      el.classList.add('tilt', 'reveal')
      if (io) {
        el.style.transitionDelay = (i % 3) * 70 + 'ms' // light stagger within a row
        io.observe(el)
      } else {
        el.classList.add('in')
      }

      // hover tilt only for mouse/pen, not touch
      el.addEventListener('pointermove', function (e) {
        if (e.pointerType === 'touch') return
        var r = el.getBoundingClientRect()
        var px = (e.clientX - r.left) / r.width - 0.5
        var py = (e.clientY - r.top) / r.height - 0.5
        el.style.transitionDelay = '0ms'
        el.classList.add('is-tilting')
        el.style.setProperty('--ry', (px * 10).toFixed(2) + 'deg')
        el.style.setProperty('--rx', (-py * 8).toFixed(2) + 'deg')
      })
      el.addEventListener('pointerleave', function () {
        el.classList.remove('is-tilting')
        el.style.setProperty('--rx', '0deg')
        el.style.setProperty('--ry', '0deg')
      })
    })
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init)
  else init()
})()
