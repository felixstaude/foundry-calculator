// Stand-ins (names and the members the mod uses only) for TextMeshPro. Nothing here runs in the game.
using UnityEngine.Events;
using UnityEngine.UI;

namespace TMPro
{
    public class TMP_Text : MaskableGraphic
    {
        public virtual string text { get; set; }
    }

    public class TextMeshProUGUI : TMP_Text { }

    public class TMP_InputField : Selectable
    {
        public class SubmitEvent : UnityEvent<string> { }
        public class OnChangeEvent : UnityEvent<string> { }
        public class SelectionEvent : UnityEvent<string> { }

        public string text { get; set; }
        public int characterLimit { get; set; }
        public bool isFocused => false;
        public SubmitEvent onEndEdit { get; set; }
        public SubmitEvent onSubmit { get; set; }
        public OnChangeEvent onValueChanged { get; set; }
        public SelectionEvent onSelect { get; set; }
        public SelectionEvent onDeselect { get; set; }
        public void ActivateInputField() { }
    }
}
