migrate(
  (app) => {
    // 1. Seed user andre_scafuracf@hotmail.com with Skip@Pass
    const users = app.findCollectionByNameOrId('_pb_users_auth_')
    try {
      app.findAuthRecordByEmail('_pb_users_auth_', 'andre_scafuracf@hotmail.com')
    } catch (_) {
      const adminUser = new Record(users)
      adminUser.setEmail('andre_scafuracf@hotmail.com')
      adminUser.setPassword('Skip@Pass')
      adminUser.setVerified(true)
      adminUser.set('name', 'Administrador PontoIntel')
      app.save(adminUser)
    }

    // 2. Seed 3 sample funcionarios
    const funcsCol = app.findCollectionByNameOrId('funcionarios')

    const sampleEmployees = [
      {
        nome: 'Maria Oliveira',
        matricula: 'MAT-0001',
        cargo: 'Analista de Sistemas',
        setor: 'TI',
        email_corporativo: 'maria.oliveira@pontointel.com.br',
        telefone: '(11) 98765-4321',
        qr_code: 'EMP-1001-m-oliveira',
        ativo: true,
      },
      {
        nome: 'João Silva',
        matricula: 'MAT-0002',
        cargo: 'Operador de Produção',
        setor: 'Operações',
        email_corporativo: 'joao.silva@pontointel.com.br',
        telefone: '(11) 98765-4322',
        qr_code: 'EMP-1002-j-silva',
        ativo: true,
      },
      {
        nome: 'Ana Costa',
        matricula: 'MAT-0003',
        cargo: 'Coordenadora de RH',
        setor: 'Recursos Humanos',
        email_corporativo: 'ana.costa@pontointel.com.br',
        telefone: '(11) 98765-4323',
        qr_code: 'EMP-1003-a-costa',
        ativo: true,
      },
    ]

    const createdEmployees = []
    for (let i = 0; i < sampleEmployees.length; i++) {
      const item = sampleEmployees[i]
      let rec
      try {
        rec = app.findFirstRecordByData('funcionarios', 'matricula', item.matricula)
      } catch (_) {
        rec = new Record(funcsCol)
        rec.set('nome', item.nome)
        rec.set('matricula', item.matricula)
        rec.set('cargo', item.cargo)
        rec.set('setor', item.setor)
        rec.set('email_corporativo', item.email_corporativo)
        rec.set('telefone', item.telefone)
        rec.set('qr_code', item.qr_code)
        rec.set('ativo', item.ativo)
        rec.set('embedding', [])
        app.save(rec)
      }
      createdEmployees.push(rec)
    }

    // 3. Seed 5 sample ponto_logs
    const pontoCol = app.findCollectionByNameOrId('ponto_logs')
    const now = new Date()
    const todayMorning = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 8, 2, 15)
      .toISOString()
      .replace('T', ' ')
      .slice(0, 19)
    const todayMidday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 1, 40)
      .toISOString()
      .replace('T', ' ')
      .slice(0, 19)
    const todayAfternoon = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 13, 5, 12)
      .toISOString()
      .replace('T', ' ')
      .slice(0, 19)

    const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000)
    const yestMorning = new Date(
      yesterday.getFullYear(),
      yesterday.getMonth(),
      yesterday.getDate(),
      7,
      58,
      30,
    )
      .toISOString()
      .replace('T', ' ')
      .slice(0, 19)
    const yestEvening = new Date(
      yesterday.getFullYear(),
      yesterday.getMonth(),
      yesterday.getDate(),
      17,
      3,
      20,
    )
      .toISOString()
      .replace('T', ' ')
      .slice(0, 19)

    const sampleLogs = [
      {
        funcionario_id: createdEmployees[0].id,
        data_hora_servidor: todayMorning,
        data_hora_cliente: todayMorning,
        tipo_entrada: 'Facial',
        dispositivo_origem: 'web-totem-01',
        geolocalizacao: '-23.550520, -46.633308',
        sincronizado: true,
        local_id: 'seed-log-1',
      },
      {
        funcionario_id: createdEmployees[1].id,
        data_hora_servidor: todayMorning,
        data_hora_cliente: todayMorning,
        tipo_entrada: 'QR',
        dispositivo_origem: 'web-totem-01',
        geolocalizacao: '-23.550520, -46.633308',
        sincronizado: true,
        local_id: 'seed-log-2',
      },
      {
        funcionario_id: createdEmployees[2].id,
        data_hora_servidor: todayMidday,
        data_hora_cliente: todayMidday,
        tipo_entrada: 'Facial',
        dispositivo_origem: 'web-tablet-refeitorio',
        geolocalizacao: '-23.550520, -46.633308',
        sincronizado: true,
        local_id: 'seed-log-3',
      },
      {
        funcionario_id: createdEmployees[0].id,
        data_hora_servidor: yestMorning,
        data_hora_cliente: yestMorning,
        tipo_entrada: 'QR',
        dispositivo_origem: 'web-totem-01',
        geolocalizacao: '-23.550520, -46.633308',
        sincronizado: true,
        local_id: 'seed-log-4',
      },
      {
        funcionario_id: createdEmployees[1].id,
        data_hora_servidor: yestEvening,
        data_hora_cliente: yestEvening,
        tipo_entrada: 'Facial',
        dispositivo_origem: 'web-totem-01',
        geolocalizacao: '-23.550520, -46.633308',
        sincronizado: true,
        local_id: 'seed-log-5',
      },
    ]

    for (let j = 0; j < sampleLogs.length; j++) {
      const slog = sampleLogs[j]
      try {
        app.findFirstRecordByData('ponto_logs', 'local_id', slog.local_id)
      } catch (_) {
        const logRec = new Record(pontoCol)
        logRec.set('funcionario_id', slog.funcionario_id)
        logRec.set('data_hora_servidor', slog.data_hora_servidor)
        logRec.set('data_hora_cliente', slog.data_hora_cliente)
        logRec.set('tipo_entrada', slog.tipo_entrada)
        logRec.set('dispositivo_origem', slog.dispositivo_origem)
        logRec.set('geolocalizacao', slog.geolocalizacao)
        logRec.set('sincronizado', slog.sincronizado)
        logRec.set('local_id', slog.local_id)
        app.save(logRec)
      }
    }
  },
  (app) => {
    // down logic
  },
)
