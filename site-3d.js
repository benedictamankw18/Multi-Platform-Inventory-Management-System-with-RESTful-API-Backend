(function () {
  function init() {
    var motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
    var canvas = document.getElementById('scene-3d')
    var ctx = canvas && canvas.getContext ? canvas.getContext('2d') : null

    if (canvas && ctx) {
      var width = 0
      var height = 0
      var dpr = 1
      var cubes = []
      var raf = null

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
          })
        }
      }

      function rotate(point, angleX, angleY) {
        var cosY = Math.cos(angleY)
        var sinY = Math.sin(angleY)
        var x = point.x * cosY - point.z * sinY
        var z = point.x * sinY + point.z * cosY

        var cosX = Math.cos(angleX)
        var sinX = Math.sin(angleX)
        var y = point.y * cosX - z * sinX
        z = point.y * sinX + z * cosX

        return { x: x, y: y, z: z }
      }

      function project(point) {
        var scale = 900 / (900 + point.z)
        return {
          x: width / 2 + point.x * scale,
          y: height / 2 + point.y * scale,
          scale: scale,
        }
      }

      function draw(time) {
        ctx.clearRect(0, 0, width, height)
        var angleX = motionQuery.matches ? 0.22 : 0.18 + Math.sin(time * 0.00022) * 0.16
        var angleY = motionQuery.matches ? 0.45 : time * 0.00014

        cubes.forEach(function (cube) {
          var projected = cubeVertices.map(function (vertex) {
            var rotated = rotate(
              {
                x: cube.x + vertex[0] * cube.size,
                y: cube.y + vertex[1] * cube.size,
                z: cube.z + vertex[2] * cube.size,
              },
              angleX + Math.sin(cube.phase) * 0.25,
              angleY + cube.phase
            )
            return project(rotated)
          })

          ctx.strokeStyle = 'rgba(67, 56, 202, 0.09)'
          ctx.lineWidth = 1
          cubeEdges.forEach(function (edge) {
            var from = projected[edge[0]]
            var to = projected[edge[1]]
            ctx.beginPath()
            ctx.moveTo(from.x, from.y)
            ctx.lineTo(to.x, to.y)
            ctx.stroke()
          })

          ctx.fillStyle = 'rgba(67, 56, 202, 0.16)'
          projected.forEach(function (point) {
            ctx.beginPath()
            ctx.arc(point.x, point.y, Math.max(0.8, point.scale * 1.5), 0, Math.PI * 2)
            ctx.fill()
          })
        })

        if (!motionQuery.matches && !document.hidden) {
          raf = window.requestAnimationFrame(draw)
        } else {
          raf = null
        }
      }

      function start() {
        if (raf || motionQuery.matches || document.hidden) return
        raf = window.requestAnimationFrame(draw)
      }

      function stop() {
        if (raf) window.cancelAnimationFrame(raf)
        raf = null
      }

      window.addEventListener('resize', function () {
        resize()
        draw(0)
        start()
      })
      document.addEventListener('visibilitychange', function () {
        if (document.hidden) stop()
        else start()
      })

      resize()
      draw(0)
      start()

      if (motionQuery.addEventListener) {
        motionQuery.addEventListener('change', function () {
          stop()
          draw(0)
          start()
        })
      }
    }

    var hero = document.querySelector('.hero-3d')
    if (hero && !motionQuery.matches) {
      hero.addEventListener('pointermove', function (event) {
        var rect = hero.getBoundingClientRect()
        if (!rect.width || !rect.height) return
        var ry = ((event.clientX - rect.left) / rect.width - 0.5) * 10
        var rx = (0.5 - (event.clientY - rect.top) / rect.height) * 8
        hero.style.setProperty('--hero-rx', rx.toFixed(2) + 'deg')
        hero.style.setProperty('--hero-ry', ry.toFixed(2) + 'deg')
      })
      hero.addEventListener('pointerleave', function () {
        hero.style.setProperty('--hero-rx', '0deg')
        hero.style.setProperty('--hero-ry', '0deg')
      })
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init)
  } else {
    init()
  }
})()
