CREATE TABLE IF NOT EXISTS org_departments (
  id bigint unsigned NOT NULL AUTO_INCREMENT,
  name varchar(120) NOT NULL,
  description varchar(300) NOT NULL DEFAULT '',
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY org_departments_name_unique (name)
);

CREATE TABLE IF NOT EXISTS org_teams (
  id bigint unsigned NOT NULL AUTO_INCREMENT,
  department_id bigint unsigned NOT NULL,
  name varchar(120) NOT NULL,
  description varchar(300) NOT NULL DEFAULT '',
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY org_teams_department_name_unique (department_id, name),
  KEY org_teams_department_idx (department_id),
  CONSTRAINT org_teams_department_fk FOREIGN KEY (department_id) REFERENCES org_departments (id)
);

CREATE TABLE IF NOT EXISTS org_agents (
  id bigint unsigned NOT NULL AUTO_INCREMENT,
  team_id bigint unsigned NOT NULL,
  name varchar(160) NOT NULL,
  email varchar(320),
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY org_agents_team_name_unique (team_id, name),
  KEY org_agents_team_idx (team_id),
  CONSTRAINT org_agents_team_fk FOREIGN KEY (team_id) REFERENCES org_teams (id)
);

CREATE TABLE IF NOT EXISTS ticket_assignments (
  ticket_id bigint unsigned NOT NULL,
  department_id bigint unsigned,
  team_id bigint unsigned,
  agent_id bigint unsigned,
  created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (ticket_id),
  KEY ticket_assignments_department_idx (department_id),
  KEY ticket_assignments_team_idx (team_id),
  KEY ticket_assignments_agent_idx (agent_id),
  CONSTRAINT ticket_assignments_ticket_fk FOREIGN KEY (ticket_id) REFERENCES tickets (id) ON DELETE CASCADE,
  CONSTRAINT ticket_assignments_department_fk FOREIGN KEY (department_id) REFERENCES org_departments (id),
  CONSTRAINT ticket_assignments_team_fk FOREIGN KEY (team_id) REFERENCES org_teams (id),
  CONSTRAINT ticket_assignments_agent_fk FOREIGN KEY (agent_id) REFERENCES org_agents (id)
);

CREATE TABLE IF NOT EXISTS ticket_labels (
  id bigint unsigned NOT NULL AUTO_INCREMENT,
  name varchar(80) NOT NULL,
  color varchar(7) NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY ticket_labels_name_unique (name)
);

CREATE TABLE IF NOT EXISTS ticket_label_links (
  ticket_id bigint unsigned NOT NULL,
  label_id bigint unsigned NOT NULL,
  created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (ticket_id, label_id),
  KEY ticket_label_links_label_idx (label_id),
  CONSTRAINT ticket_label_links_ticket_fk FOREIGN KEY (ticket_id) REFERENCES tickets (id) ON DELETE CASCADE,
  CONSTRAINT ticket_label_links_label_fk FOREIGN KEY (label_id) REFERENCES ticket_labels (id)
);

CREATE TABLE IF NOT EXISTS custom_field_definitions (
  id bigint unsigned NOT NULL AUTO_INCREMENT,
  field_key varchar(80) NOT NULL,
  name varchar(120) NOT NULL,
  description varchar(300) NOT NULL DEFAULT '',
  field_type enum('text','textarea','number','date','single_select','multi_select','boolean') NOT NULL,
  scope enum('global','department') NOT NULL DEFAULT 'global',
  department_id bigint unsigned,
  required boolean NOT NULL DEFAULT false,
  enabled boolean NOT NULL DEFAULT true,
  options_json json NOT NULL,
  position int NOT NULL DEFAULT 0,
  version int NOT NULL DEFAULT 1,
  created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY custom_field_definitions_key_unique (field_key),
  KEY custom_field_definitions_department_idx (department_id),
  KEY custom_field_definitions_scope_idx (enabled, scope, department_id, position),
  CONSTRAINT custom_field_definitions_department_fk FOREIGN KEY (department_id) REFERENCES org_departments (id)
);

CREATE TABLE IF NOT EXISTS ticket_custom_field_values (
  ticket_id bigint unsigned NOT NULL,
  field_id bigint unsigned NOT NULL,
  value_json json NOT NULL,
  created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (ticket_id, field_id),
  KEY ticket_custom_field_values_field_idx (field_id),
  CONSTRAINT ticket_custom_field_values_ticket_fk FOREIGN KEY (ticket_id) REFERENCES tickets (id) ON DELETE CASCADE,
  CONSTRAINT ticket_custom_field_values_field_fk FOREIGN KEY (field_id) REFERENCES custom_field_definitions (id)
);

INSERT IGNORE INTO org_departments (name, description) VALUES
  ('Поддержка', 'Обработка обращений и контроль SLA'),
  ('Отдел продаж', 'Коммерческие обращения и сопровождение сделок'),
  ('Боты', 'Автоматизация и сценарии самообслуживания'),
  ('Тестовый', 'Проверка процессов и интеграций');

INSERT IGNORE INTO org_teams (department_id, name, description)
SELECT id, 'Поддержка продукта', 'Длинные заявки и доработки продукта' FROM org_departments WHERE name = 'Поддержка';
INSERT IGNORE INTO org_teams (department_id, name, description)
SELECT id, 'Первая линия', 'Быстрые чаты и первичная диагностика' FROM org_departments WHERE name = 'Поддержка';
INSERT IGNORE INTO org_teams (department_id, name, description)
SELECT id, 'Платежи', 'Платёжные обращения' FROM org_departments WHERE name = 'Поддержка';
INSERT IGNORE INTO org_teams (department_id, name, description)
SELECT id, 'Входящая линия', 'Распределение новых обращений' FROM org_departments WHERE name = 'Поддержка';
INSERT IGNORE INTO org_teams (department_id, name, description)
SELECT id, 'Документы', 'Документы и справки' FROM org_departments WHERE name = 'Поддержка';
INSERT IGNORE INTO org_teams (department_id, name, description)
SELECT id, 'Продажи', 'Работа с коммерческими запросами' FROM org_departments WHERE name = 'Отдел продаж';
INSERT IGNORE INTO org_teams (department_id, name, description)
SELECT id, 'Автоматизация', 'Сценарии ботов и качество автоматических ответов' FROM org_departments WHERE name = 'Боты';
INSERT IGNORE INTO org_teams (department_id, name, description)
SELECT id, 'QA', 'Тестирование и воспроизведение ошибок' FROM org_departments WHERE name = 'Тестовый';

INSERT IGNORE INTO org_agents (team_id, name, email)
SELECT id, 'Алексей Морозов', NULL FROM org_teams WHERE name = 'Поддержка продукта';
INSERT IGNORE INTO org_agents (team_id, name, email)
SELECT id, 'Мария Крылова', NULL FROM org_teams WHERE name = 'Первая линия';

INSERT IGNORE INTO ticket_labels (name, color) VALUES
  ('VIP', '#7C3AED'),
  ('Ожидает релиз', '#D97706'),
  ('Дубликат', '#64748B'),
  ('Нужен анализ', '#2563EB');

INSERT IGNORE INTO custom_field_definitions
  (field_key, name, description, field_type, scope, required, options_json, position)
VALUES
  ('product_area', 'Раздел продукта', 'Часть продукта, к которой относится обращение', 'single_select', 'global', false, JSON_ARRAY('Личный кабинет', 'Платежи', 'Интеграции', 'Мобильное приложение', 'Другое'), 10),
  ('affected_users', 'Затронуто пользователей', 'Оценка масштаба проблемы', 'number', 'global', false, JSON_ARRAY(), 20),
  ('reproduced_at', 'Дата воспроизведения', 'Когда ошибку удалось воспроизвести', 'date', 'global', false, JSON_ARRAY(), 30);

INSERT IGNORE INTO ticket_assignments (ticket_id, department_id, team_id, agent_id)
SELECT t.id, team.department_id, team.id, agent.id
FROM tickets t
JOIN org_teams team ON team.name = t.group_name
LEFT JOIN org_agents agent ON agent.team_id = team.id AND agent.name = t.assignee;

INSERT IGNORE INTO ticket_assignments (ticket_id, department_id, team_id, agent_id)
SELECT t.id, team.department_id, team.id, agent.id
FROM tickets t
JOIN org_teams team ON team.name = 'Поддержка продукта'
LEFT JOIN org_agents agent ON agent.team_id = team.id AND agent.name = t.assignee;
