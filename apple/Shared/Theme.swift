import SwiftUI

/// 프로 관제 UI와 맞춘 고대비 다크 색
enum SQTheme {
    static let bg = Color(red: 0.043, green: 0.051, blue: 0.063) // #0B0D10
    static let panel = Color(red: 0.078, green: 0.094, blue: 0.122) // #14181F
    static let border = Color(red: 0.137, green: 0.165, blue: 0.212) // #232A36
    static let muted = Color(red: 0.545, green: 0.584, blue: 0.659)
    static let green = Color(red: 0.063, green: 0.725, blue: 0.506) // #10B981
    static let blue = Color(red: 0.231, green: 0.510, blue: 0.965) // #3B82F6
    static let amber = Color(red: 0.961, green: 0.620, blue: 0.043) // #F59E0B
    static let red = Color(red: 0.937, green: 0.267, blue: 0.267) // #EF4444
}

struct ChipStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.caption.weight(.semibold))
            .padding(.horizontal, 8)
            .padding(.vertical, 6)
            .background(SQTheme.panel)
            .overlay(RoundedRectangle(cornerRadius: 6).stroke(SQTheme.border))
            .clipShape(RoundedRectangle(cornerRadius: 6))
            .opacity(configuration.isPressed ? 0.7 : 1)
    }
}

struct TabChipStyle: ButtonStyle {
    var active: Bool
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.caption.weight(.semibold))
            .padding(.horizontal, 10)
            .padding(.vertical, 7)
            .foregroundStyle(active ? Color.white : SQTheme.muted)
            .background(active ? Color.white.opacity(0.08) : .clear)
            .overlay(
                RoundedRectangle(cornerRadius: 6)
                    .stroke(active ? Color.white.opacity(0.2) : SQTheme.border)
            )
            .clipShape(RoundedRectangle(cornerRadius: 6))
    }
}

/// GO가 나가지 않은 까닭을 GO 버튼 바로 위에 보여 줍니다.
struct GoNoticeBar: View {
    var text: String?
    var body: some View {
        if let text {
            Text(text)
                .font(.subheadline.bold())
                .foregroundStyle(Color.black)
                .multilineTextAlignment(.center)
                .frame(maxWidth: .infinity)
                .padding(10)
                .background(SQTheme.amber)
        }
    }
}
