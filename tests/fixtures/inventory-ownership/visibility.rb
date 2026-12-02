module Tools
  private
  def hidden; end
  def self.visible; end
end
class Widget
  private def inline; end
  if private
    private
    def conditional; end
  end
  def twin; end
  def self.twin; end
  private_class_method :twin
  private.something(:twin)
  def obj.run; end
end
def export; end
