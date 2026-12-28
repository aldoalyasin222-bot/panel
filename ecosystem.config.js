      module.exports = {
        apps: [{
          name: 'panel',
          script: 'npm',
          args: 'start',
          interpreter: 'none',
          cwd: __dirname,
          env: {
            'PATH': '/root/.nvm/versions/node/v22.24.0/bin:/root/.local/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
'HOST': '0.0.0.0',
'PORT': '30000',
'NODE_ENV': 'production'
          },
          autorestart: true,
          max_restarts: 10,
          restart_delay: 1000
        }]
      }
