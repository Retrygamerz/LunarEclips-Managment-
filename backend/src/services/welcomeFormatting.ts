export function interpolateWelcomeText(template: string, userMention: string, serverName: string, memberCount: number) {
  return template
    .replaceAll("{user}", userMention)
    .replaceAll("{server}", serverName)
    .replaceAll("{memberCount}", String(memberCount));
}
