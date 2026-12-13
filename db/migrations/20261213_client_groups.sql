CREATE TABLE IF NOT EXISTS client_groups (
  id bigint unsigned NOT NULL AUTO_INCREMENT,
  name varchar(120) NOT NULL,
  description varchar(300) NOT NULL DEFAULT '',
  created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY client_groups_name_unique (name)
);

CREATE TABLE IF NOT EXISTS client_automation_rules (
  id bigint unsigned NOT NULL AUTO_INCREMENT,
  name varchar(160) NOT NULL,
  domain_mask varchar(260) NOT NULL,
  group_id bigint unsigned NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY client_automation_group_idx (group_id),
  KEY client_automation_enabled_idx (enabled),
  CONSTRAINT client_automation_group_id_client_groups_id_fk FOREIGN KEY (group_id) REFERENCES client_groups (id)
);

CREATE TABLE IF NOT EXISTS client_group_memberships (
  contact_id bigint unsigned NOT NULL,
  group_id bigint unsigned NOT NULL,
  source enum('manual','automation') NOT NULL,
  rule_id bigint unsigned NULL,
  created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (contact_id),
  KEY client_membership_group_idx (group_id),
  KEY client_membership_rule_idx (rule_id),
  CONSTRAINT client_membership_contact_id_contacts_id_fk FOREIGN KEY (contact_id) REFERENCES contacts (id) ON DELETE CASCADE,
  CONSTRAINT client_membership_group_id_client_groups_id_fk FOREIGN KEY (group_id) REFERENCES client_groups (id),
  CONSTRAINT client_membership_rule_id_client_automation_rules_id_fk FOREIGN KEY (rule_id) REFERENCES client_automation_rules (id) ON DELETE SET NULL
);

INSERT IGNORE INTO client_groups (name, description) VALUES
  ('Ключевые клиенты', 'Клиенты с приоритетным сопровождением'),
  ('Партнёры', 'Партнёрские организации и интеграционные команды');
