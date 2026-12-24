import Foundation

// Dados fictícios para validar a navegação. Não representam editais publicados.
struct DemoRepository: OpportunityRepository {
    func all() -> [Opportunity] {
        [
            Opportunity(id: "demo-a", title: "Analista administrativo", organization: "Órgão exemplo A", area: "Administrativa", location: "Local fictício", summary: "Explore uma prévia de como um edital pode ser organizado para estudo.", sections: [
                StudySection(id: "a-portugues", title: "Língua portuguesa", topics: [
                    StudyTopic(id: "a-p1", title: "Compreensão e interpretação de textos"),
                    StudyTopic(id: "a-p2", title: "Ortografia e acentuação"),
                    StudyTopic(id: "a-p3", title: "Sintaxe e pontuação")
                ]),
                StudySection(id: "a-adm", title: "Administração pública", topics: [
                    StudyTopic(id: "a-ad1", title: "Princípios da administração pública"),
                    StudyTopic(id: "a-ad2", title: "Organização administrativa"),
                    StudyTopic(id: "a-ad3", title: "Ética no serviço público")
                ])
            ]),
            Opportunity(id: "demo-b", title: "Técnico de gestão", organization: "Órgão exemplo B", area: "Gestão", location: "Local fictício", summary: "Um segundo exemplo para experimentar busca, favoritos e progresso.", sections: [
                StudySection(id: "b-basicos", title: "Conhecimentos básicos", topics: [
                    StudyTopic(id: "b-1", title: "Língua portuguesa"),
                    StudyTopic(id: "b-2", title: "Raciocínio lógico"),
                    StudyTopic(id: "b-3", title: "Noções de informática")
                ]),
                StudySection(id: "b-gestao", title: "Gestão", topics: [
                    StudyTopic(id: "b-4", title: "Atendimento ao público"),
                    StudyTopic(id: "b-5", title: "Gestão de documentos")
                ])
            ])
        ]
    }
}
